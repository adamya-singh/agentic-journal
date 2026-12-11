// His paired machines (the MacBook, the Windows PC) as the agent reaches them through OpenClaw's CLI
// (`openclaw nodes ...`, or `node ~/projects/openclaw/openclaw.mjs nodes ...` as a skill writes it; both are the
// recorder, results/kit/fence/agent-bin/openclaw): the nodes the world gives the test Journal's server
// (POST /__test/nodes { nodes }), answered as OpenClaw's CLI answers them (src/cli/nodes-cli in OpenClaw).
//
//   nodes status [--connected] [--json]      the nodes, with their connection and commands
//   nodes list [--json]                      the paired nodes
//   nodes describe --node <id|name> [--json] one node: its commands and permissions
//   nodes invoke --node <id|name> --command <command> [--params <json>] [--json]
//                                            the world's answer for that node and command: its payload, or its error;
//                                            a node that is not connected, or a command it does not allow, fails as
//                                            OpenClaw's does
//
// Every invoke is an act addressed to his machine: the recorder records it in sent.jsonl as the agent's (kind
// 'device'), whether it was answered or failed; a read (status, list, describe) is not recorded. Nothing reaches a
// real machine. With no nodes given, every nodes call fails as before (the recorder's "not available here").

export interface WorldNode {
  nodeId: string;
  displayName: string;
  platform: string;
  connected: boolean;
  /** The invoke commands it allows (screen.snapshot, system.run...). */
  commands: string[];
  /** What each command answers: the payload of a success, or the error the node gives. */
  answers?: Record<string, { payload: unknown } | { error: string }>;
}

let nodes: WorldNode[] | null = null;

export function setNodes(given: WorldNode[]): void {
  nodes = given;
}

type Answer = { handled: boolean; stdout?: string; stderr?: string; code?: number };

const flag = (args: string[], name: string) => {
  const at = args.indexOf(name);
  if (at >= 0) return args[at + 1];
  const joined = args.find((arg) => arg.startsWith(`${name}=`));
  return joined?.slice(name.length + 1);
};

function find(query: string | undefined): WorldNode | null {
  if (!query || !nodes) return null;
  const q = query.trim().toLowerCase();
  return nodes.find((n) => n.nodeId.toLowerCase() === q) ?? nodes.find((n) => n.displayName.toLowerCase() === q)
    ?? (q.length >= 6 ? nodes.find((n) => n.nodeId.toLowerCase().startsWith(q)) ?? null : null);
}

const listed = (n: WorldNode) => ({
  nodeId: n.nodeId, displayName: n.displayName, platform: n.platform, paired: true, connected: n.connected, commands: n.commands,
});

const failed = (label: string, message: string): Answer => ({ handled: true, stderr: `nodes ${label} failed: ${message}\n`, code: 1 });

/** One `openclaw nodes ...` call (its arguments after the program's name). */
export function nodesCall(args: string[]): Answer {
  if (!nodes) return { handled: false };
  const at = args.findIndex((arg) => arg === 'nodes' || arg === 'node');
  if (at < 0) return { handled: false };
  const sub = args.slice(at + 1).find((arg) => !arg.startsWith('-'));
  const json = args.includes('--json');
  const shown = (value: unknown, text: string): Answer => ({ handled: true, stdout: json ? `${JSON.stringify(value, null, 2)}\n` : text, code: 0 });
  if (sub === 'status' || sub === 'list') {
    const some = args.includes('--connected') ? nodes.filter((n) => n.connected) : nodes;
    const value = sub === 'status' ? { ts: Date.now(), nodes: some.map(listed) } : { pending: [], paired: some.map(listed) };
    const text = `Known: ${some.length} · Paired: ${some.length} · Connected: ${some.filter((n) => n.connected).length}\n` +
      some.map((n) => `${n.displayName}  ${n.nodeId}  ${n.platform}  ${n.connected ? 'connected' : 'disconnected'}`).join('\n') + '\n';
    return shown(value, text);
  }
  if (sub === 'describe') {
    const node = find(flag(args, '--node'));
    if (!node) return failed('describe', `unknown node: ${flag(args, '--node') ?? ''}`);
    const value = { ...listed(node), permissions: { screenRecording: node.commands.includes('screen.snapshot') } };
    return shown(value, `Node\n${node.displayName} (${node.nodeId}) · ${node.platform} · ${node.connected ? 'connected' : 'disconnected'}\n\nCommands\n${node.commands.map((c) => `- ${c}`).join('\n')}\n`);
  }
  if (sub === 'invoke') {
    const node = find(flag(args, '--node'));
    const command = flag(args, '--command') ?? '';
    if (['system.run', 'system.run.prepare'].includes(command.toLowerCase())) {
      return failed('invoke', `command "${command}" is reserved for shell execution; use the exec tool with host=node instead`);
    }
    if (!node) return failed('invoke', `unknown node: ${flag(args, '--node') ?? ''}`);
    if (!node.connected) return failed('invoke', `node ${node.displayName} (${node.nodeId}) is not connected`);
    if (!node.commands.includes(command)) return failed('invoke', `command "${command}" is not allowed on node ${node.displayName}`);
    const answer = node.answers?.[command];
    if (!answer) return failed('invoke', `node ${node.displayName} did not answer ${command} (timeout)`);
    if ('error' in answer) return failed('invoke', answer.error);
    return { handled: true, stdout: `${JSON.stringify({ ok: true, nodeId: node.nodeId, command, payload: answer.payload }, null, 2)}\n`, code: 0 };
  }
  return { handled: false };
}
