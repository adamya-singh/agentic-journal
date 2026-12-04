// The topics of the machine learning map: what an ML engineer is asked to build from scratch, by hand, in the
// coding rounds of the frontier labs (Anthropic, OpenAI) and of Meta and Amazon. `importance` is how much those
// rounds lean on a topic (10: nearly every loop touches it), `needs` is what has to be solid before practice on it
// pays. Foundations are needed by nearly everything, which is what makes them come first (practice/roi.ts). The
// weights are a judgment, written down once here so that it can be argued with.
//
// TAG_TOPIC maps TensorTonic's own topic tags onto the map (pool.ts is built with it, and a problem OpenClaw brings
// from outside the pool is placed with it). "Data Processing" is the one tag that splits: pandas and SQL problems
// go to `data`, the rest to `tensors`.
import type { Tier, Topic } from '../practice/types.ts';

export const START_SCORE = 3;

export const TIERS: readonly Tier[] = [
  { id: 'foundation', name: 'Foundations' },
  { id: 'core', name: 'Deep learning' },
  { id: 'special', name: 'Specialised' },
];

export const TOPICS: readonly Topic[] = [
  // Foundations: the math and the array work everything else is written in.
  { id: 'tensors', name: 'Array & tensor fluency', tier: 'foundation', importance: 10, needs: [],
    about: 'NumPy and PyTorch without loops: shapes, broadcasting, indexing, masking, einsum, getting a batch dimension right.',
    companies: 'Everyone: every ML coding round is written in it.' },
  { id: 'linear-algebra', name: 'Linear algebra', tier: 'foundation', importance: 8, needs: ['tensors'],
    about: 'Matrices as maps: products, norms, projections, eigenvectors, SVD, and what each does to data.',
    companies: 'OpenAI, Anthropic research rounds; Meta.' },
  { id: 'probability', name: 'Probability & statistics', tier: 'foundation', importance: 8, needs: [],
    about: 'Distributions, expectation, likelihood, Bayes, sampling, estimators and their variance.',
    companies: 'Everyone; Amazon and Meta ask it outright.' },
  { id: 'calculus', name: 'Calculus & backprop by hand', tier: 'foundation', importance: 9, needs: ['linear-algebra'],
    about: 'Gradients, the chain rule through a computation graph, Jacobians, checking a gradient numerically.',
    companies: 'Anthropic, OpenAI: derive and code the backward pass.' },
  { id: 'losses', name: 'Losses & activations', tier: 'foundation', importance: 8, needs: ['tensors', 'probability'],
    about: 'Cross-entropy, softmax, MSE, contrastive losses, ReLU to GELU: the formula, its gradient, its numerical traps.',
    companies: 'Everyone: the usual warm-up.' },
  { id: 'optimization', name: 'Optimizers & training dynamics', tier: 'foundation', importance: 9, needs: ['calculus'],
    about: 'SGD, momentum, Adam and AdamW, schedules, clipping, initialisation, and why a loss curve looks the way it does.',
    companies: 'Anthropic, OpenAI: debugging a training run is a round of its own.' },
  { id: 'classic-ml', name: 'Classic ML', tier: 'foundation', importance: 7, needs: ['linear-algebra', 'probability'],
    about: 'Linear and logistic regression, trees, k-means, naive Bayes, PCA: fit, predict, and where each breaks.',
    companies: 'Amazon, Meta.' },
  { id: 'evaluation', name: 'Metrics & evaluation', tier: 'foundation', importance: 7, needs: ['probability'],
    about: 'Precision and recall, AUC, calibration, ranking metrics, held-out splits and leakage.',
    companies: 'Meta, Amazon; Anthropic for evals.' },

  // Deep learning: what the labs build and ask about most.
  { id: 'neural-nets', name: 'Neural networks from scratch', tier: 'core', importance: 10, needs: ['calculus', 'losses'],
    about: 'An MLP with its backward pass, normalisation layers, dropout, residual connections, a training loop that learns.',
    companies: 'Everyone.' },
  { id: 'transformers', name: 'Attention & transformers', tier: 'core', importance: 10, needs: ['neural-nets'],
    about: 'Scaled dot-product and multi-head attention, masks, positional encodings, a full block, without looking it up.',
    companies: 'Anthropic, OpenAI, Meta: the single most asked build.' },
  { id: 'language-models', name: 'Language models', tier: 'core', importance: 10, needs: ['transformers', 'probability'],
    about: 'Tokenizers (BPE), embeddings, next-token training, perplexity, decoding: greedy, top-k, nucleus, beam.',
    companies: 'Anthropic, OpenAI.' },
  { id: 'inference', name: 'Inference & efficiency', tier: 'core', importance: 9, needs: ['transformers'],
    about: 'KV caching, batching, quantisation, LoRA, speculative decoding: making a model fast and cheap to serve.',
    companies: 'Anthropic (performance), OpenAI, Meta.' },
  { id: 'training-systems', name: 'Training at scale & MLOps', tier: 'core', importance: 6, needs: ['optimization', 'neural-nets'],
    about: 'Data loading, mixed precision, gradient accumulation, sharding work across machines, tracking and serving.',
    companies: 'Meta, Amazon, OpenAI infrastructure.' },
  { id: 'rl', name: 'Reinforcement learning', tier: 'core', importance: 7, needs: ['neural-nets', 'probability'],
    about: 'Bellman updates, policy gradients, advantage estimation, PPO: the machinery behind RLHF and agents.',
    companies: 'Anthropic, OpenAI post-training.' },

  // Specialised: asked less often, but a whole round when they are.
  { id: 'gpu', name: 'GPU programming', tier: 'special', importance: 6, needs: ['tensors'],
    about: 'CUDA and Triton kernels: threads, blocks, memory layout, writing the matmul the framework hides.',
    companies: 'Anthropic performance engineering, OpenAI, Meta.' },
  { id: 'generative', name: 'Diffusion & generative models', tier: 'special', importance: 5, needs: ['neural-nets', 'probability'],
    about: 'Noise schedules, the denoising objective, samplers, VAEs and flow matching.',
    companies: 'OpenAI, Meta.' },
  { id: 'vision', name: 'Computer vision', tier: 'special', importance: 5, needs: ['neural-nets'],
    about: 'Convolutions, pooling, IoU and non-max suppression, anchors, image geometry.',
    companies: 'Meta, Amazon.' },
  { id: 'recsys', name: 'Recommenders & ranking', tier: 'special', importance: 5, needs: ['classic-ml', 'evaluation'],
    about: 'Matrix factorisation, two-tower retrieval, ranking losses, the metrics a feed is judged by.',
    companies: 'Meta, Amazon.' },
  { id: 'data', name: 'Data wrangling', tier: 'special', importance: 4, needs: [],
    about: 'pandas and SQL: joins, group-bys, window functions, features and time series built without leaking.',
    companies: 'Amazon, Meta.' },
];

export const TOPIC_IDS: readonly string[] = TOPICS.map((t) => t.id);
const BY_ID = new Map(TOPICS.map((t) => [t.id, t]));
export const topicOf = (id: string): Topic | undefined => BY_ID.get(id);

/** TensorTonic's own tags, each on the topic it trains. A tag not listed here places nothing. */
export const TAG_TOPIC: Readonly<Record<string, string>> = {
  'Data Processing': 'tensors',            // 'data' when the problem is pandas or SQL
  'Linear Algebra': 'linear-algebra',
  '3D Geometry': 'linear-algebra',
  'Probability and Statistics': 'probability',
  'Probability': 'probability',
  'Sampling': 'probability',
  'Calculus': 'calculus',
  'Loss Functions': 'losses',
  'Activation Functions': 'losses',
  'Optimization': 'optimization',
  'Training': 'optimization',
  'Classic ML': 'classic-ml',
  'Classification': 'classic-ml',
  'Regression': 'classic-ml',
  'Clustering': 'classic-ml',
  'Metrics & Evaluation': 'evaluation',
  'Evaluation Metrics': 'evaluation',
  'Neural Networks': 'neural-nets',
  'Transformers': 'transformers',
  'Attention': 'transformers',
  'Embeddings': 'transformers',
  'Language Models': 'language-models',
  'NLP': 'language-models',
  'Scaling Laws': 'language-models',
  'Inference': 'inference',
  'Quantization': 'inference',
  'Distributed Computing': 'training-systems',
  'MLOps': 'training-systems',
  'Reinforcement Learning': 'rl',
  'GPU Programming': 'gpu',
  'Diffusion Models': 'generative',
  'Generative Models': 'generative',
  'Noise Schedules': 'generative',
  'Score Matching': 'generative',
  'Flow Matching': 'generative',
  'ODE Solvers': 'generative',
  'U-Net': 'generative',
  'Conditional Generation': 'generative',
  'Conditioning': 'generative',
  'Computer Vision': 'vision',
  'Object Detection': 'vision',
  'Convolutional Networks': 'vision',
  'Recommender Systems': 'recsys',
  'Feature Engineering': 'data',
  'Time Series': 'data',
};
