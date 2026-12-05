# Media downloads and streaming: what the code can't tell you

- Private: ~/media-stack/config.json and credentials.json (never in the repo or a chat). Setup order: `npm run media:stack` init, up, provision, then `scripts/install-media-stack.sh`. Run the CLI with no arguments for usage.
- VPN: Proton VPN Plus; a WireGuard config for a P2P server with NAT-PMP on and Moderate NAT off; import-proton with an absolute path. Tag every Prowlarr source journal-vpn, rerun provision, then verify-vpn, then enable. Saving a Proton file does not switch mode.
- Direct mode: no inbound port forwarding; peers may be limited by apartment NAT.
- Never start Journal-category torrents by hand or write into the managed data tree. Completed files are never auto-evicted.
- Image update: back up config, lock-images, review digests, up, run `scripts/media-stack-smoke.ts`; keep the old lock. Restart all VPN services together after recreating Gluetun.
- Remote admin: ssh -N -L 9696:127.0.0.1:9696 ubuntu-laptop.
- Drive: WD20EARS, NTFS3 (UUID 317D75F1159CD40F) at /mnt/journal-media, plugged straight into USB 3 (a hub caused resets). The fstab option `force` avoids a manual ntfsfix after a dirty unplug. Journal data is in /mnt/journal-media/agentic-journal. Budget 1000 GiB, 50 GiB kept free.
- Host-only files, not installed by the script: hdd-mount.conf drop-ins on the stack, guard and worker units; udev 99-journal-media-recover.rules, which runs journal-media-recover (30 s settle, JOURNAL_MEDIA_SETTLE).
- The JMS578 enclosure (152d:0578) on UAS hung the AMD xHCI under heavy writes: /etc/modprobe.d/usb-storage-jmicron.conf sets quirk `u`, baked into the initramfs. To reset a hung xHCI: unbind and bind 0000:04:00.3 on xhci_hcd.
- Prowlarr may put an HTTP proxy URL in magnetUrl: send it as Sonarr's downloadUrl (host prowlarr:9696). A Sonarr "approved" response is not a grab; check the queue.
- Migration backups: ~/.cache/media-hdd-migration-20261027/ (private).
