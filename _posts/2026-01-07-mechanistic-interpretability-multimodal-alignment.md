---
title: "Reading Multimodal Alignment Through Mechanistic Interpretability"
subtitle: "What sparse autoencoders, crosscoders, and training-time feature dynamics reveal about how vision meets language."
description: "Research notes connecting sparse autoencoders, sparse crosscoders, layer-wise vision-to-language alignment, and pretraining feature evolution."
date: 2026-01-07
authors: Yihang Du
tags:
  - Interpretability
  - Multimodal
lang: en
cover: /assets/img/blog/mechanistic-multimodal-alignment/sae-crosscoder-overview.png
cover_alt: "Two mechanistic microscopes for multimodal models: layer-wise vision-to-language probing with text-only SAEs (depth axis) and cross-checkpoint feature tracking with sparse crosscoders (time axis)."
cover_caption: "Two complementary lenses from mechanistic interpretability: probing where visual tokens enter language feature space across transformer depth, and tracking when interpretable features emerge and stabilize across training checkpoints."
math: true
cite: true
---

Standard multimodal benchmarks tell us *whether* a vision-language model answers a visual question correctly, not *where* or *when* visual patches actually enter the language model's conceptual vocabulary. A model can score well on VQA while still relying on brittle language priors, or fail to ground fine-grained visual details even after its alignment loss plateaus.

Over the past year, dictionary learning methods from mechanistic interpretability—specifically **Sparse Autoencoders (SAEs)** and **Sparse Crosscoders**—have begun to open this black box along two orthogonal axes. Along the **depth axis**, text-trained SAEs reveal where visual representations migrate into language feature space inside a transformer. Along the **time axis**, temporal crosscoders track how interpretable features emerge, rotate, persist, and become causally active over training. Put together, these two lines of work offer a much sharper vocabulary for diagnosing—and ultimately designing—multimodal alignment.

<div class="callout">
  <span class="callout-title">Context</span>
  <p>These notes synthesize recent papers on sparse dictionary learning for language and vision-language models, connecting layer-wise cross-modal probing (Venhoff et al., 2025), pretraining concept evolution (Ge et al., 2025; Bayazit et al., 2025; Sawmya et al., 2025), and sparse crosscoders (Lindsey et al., 2024).</p>
</div>

## From Polysemantic Neurons to Shared Dictionaries

Inspecting individual neurons in a transformer rarely yields clean explanations. Because neural networks pack far more concepts than they have hidden dimensions—a phenomenon known as *superposition*—most neurons are polysemantic, firing for unrelated combinations of syntax, textures, and semantic topics.[^superposition]

### Sparse Autoencoders as a Concept Microscope

A **Sparse Autoencoder (SAE)** resolves superposition by projecting a model's residual or MLP activation $a(x) \in \mathbb{R}^{d_{\text{model}}}$ into a much higher-dimensional, overcomplete latent space ($d_{\text{sae}} \gg d_{\text{model}}$) while penalizing the number of simultaneously active latents:

$$
f(x) = \sigma\!\left(W_{\text{enc}} a(x) + b_{\text{enc}}\right), \qquad \hat{a}(x) = W_{\text{dec}} f(x) + b_{\text{dec}}.
$$

Unlike a classical autoencoder—which compresses through a narrow bottleneck—an SAE expands dimensionality so that each input is reconstructed from a sparse linear combination of a few monosemantic dictionary directions (the columns of $W_{\text{dec}}$). Once trained, the interpretive task shifts from raw neurons to labeling dictionary atoms, typically via two complementary families of methods:

- **Input-based labeling (`MaxAct`, `PruningMaxAct`, `AutoInterp`):** collect corpus snippets that maximally activate feature $i$, optionally prune irrelevant tokens to isolate the minimal trigger, and summarize the shared concept with an automated LLM judge validated on held-out positive and negative examples.
- **Output-based labeling (`VocabProj`):** project a decoder direction $w_i$ directly onto the language model's unembedding matrix to see which output tokens the feature promotes.

### Why Crosscoders Are Needed Across Checkpoints or Modalities

Training independent SAEs on separate layers, training checkpoints, or model variants creates an immediate alignment headache: feature `#520` in checkpoint $\theta_1$ has no guaranteed correspondence to any single feature in checkpoint $\theta_2$, and features frequently split or merge across independent dictionaries.

**Sparse Crosscoders** (Lindsey et al., 2024) solve this by learning a *single shared sparse latent* $f(x) \in \mathbb{R}^{d\_{\text{sae}}}$ that jointly encodes and reconstructs a set of activation streams $\Theta = \lbrace \theta\_0, \theta\_1, \dots, \theta\_T \rbrace$—whether those streams represent different pretraining checkpoints, different layers, a base vs. instruction-tuned model pair, or distinct modalities:[^crosscoder]

```python
# Sparse Crosscoder over a set of snapshots / streams Theta
# Inputs: a_theta[x] in R^{d_model} for each theta in Theta

pre_act = sum(W_enc[theta] @ a[theta] for theta in Theta) + b_enc
f = sparse_activation(pre_act)                # shared sparse code (e.g., JumpReLU)

loss_recon = 0.0
for theta in Theta:
    a_hat = W_dec[theta] @ f + b_dec[theta]   # stream-specific reconstruction
    loss_recon += mse(a[theta], a_hat)

loss = loss_recon + lam * sparsity_penalty(f)
```

This simple architectural twist unlocks direct cross-stream measurement. Because feature index $i$ is shared across every $\theta \in \Theta$, the $\ell\_2$ norm of the $i$-th decoder column $\lVert W\_{\text{dec}, i}^\theta \rVert\_2$ measures **how strongly feature $i$ is expressed in stream $\theta$**, while the cosine similarity between $W\_{\text{dec}, i}^{\theta\_a}$ and $W\_{\text{dec}, i}^{\theta\_b}$ tracks **how that concept's representation rotates** across training or fine-tuning.

| Probe Architecture | Inputs Modeled | Shared Space | Primary Readout | Key Caveat |
| --- | --- | --- | --- | --- |
| **Single-Layer SAE** | One layer of one model | Text or vision dictionary at layer $l$ | Reconstruction MSE, $\ell_0$ sparsity, concept labels | Feature IDs do not align across layers or checkpoints |
| **Temporal Crosscoder** | Same layer across checkpoints $\Theta$ | Joint latent $f(x)$ over training time | Decoder column norms & direction cosine trajectories | Presence does not prove causal use without intervention |
| **Model-Diff / Cross-Modal Crosscoder** | Base vs. tuned model, or vision & text streams | Shared vs. stream-exclusive latents | Exclusive features, alignment drift, steering vectors | Capacity competition can make exclusive features denser |

## Depth Axis: How Visual Tokens Enter Language Space

A foundational question in multimodal LLM design is deceptively simple: when visual patch embeddings from a Vision Transformer (ViT) are projected into a frozen language model via a linear adapter, *at which layer do they actually speak the language model's internal language?*

Venhoff et al. (2025) isolate this question in a clean controlled setup (following LiMBeR): both the ViT and the LLM remain strictly frozen, connected only by a trained linear projector.[^venhoff] Rather than training a new multimodal probe from scratch, they run **text-only pre-trained SAEs** from each LLM layer $l$ directly on the visual token activations $V_1, \dots, V_N$ and compare them against a text-only baseline where the image is replaced by its caption.

### A Three-Stage Diagnostic Ladder

Evaluating cross-modal alignment with a text-only SAE requires passing three increasingly strict checks—each designed to catch a shortcut that can fool the previous one:

1. **SAE Reconstruction Error ($E_l$) — the fluency check.**  
   At layer $l$, measure the mean squared reconstruction error across visual tokens:
   $$
   E_l = \frac{1}{N} \sum_{i=1}^{N} \lVert V_i - \text{SAE}_l(V_i) \rVert_2^2.
   $$
   Low $E_l$ indicates that the text-trained dictionary can faithfully represent visual activations; high $E_l$ means the visual vectors still behave like an out-of-distribution foreign signal.

2. **Sparsity Sanity Check ($S_l$) — the conciseness check.**  
   Low reconstruction error alone is easy to game: an SAE can brute-force an unfamiliar vector by firing hundreds of unrelated text features simultaneously. To rule this out, Venhoff et al. track the normalized active feature ratio:
   $$
   S_l = \frac{1}{d_{\text{sae}}} \left( \frac{1}{N} \sum_{i=1}^{N} \lVert f_l(V_i) \rVert_0 \right),
   $$
   where the $\ell\_0$ norm counts active latents in the *internal sparse code* $f\_l(V\_i)$ (not the dense reconstructed vector).[^sparsity] Genuine alignment requires $S\_l$ to stay as sparse as it is on pure text.

3. **Feature Description Alignment — the semantic accuracy check.**  
   Even a sparse reconstruction could fire the *wrong* concepts. For each image and layer, the top-3 most strongly activated text-SAE features are mapped to their pre-computed natural-language descriptions, and a judge model scores whether those descriptions match visual concepts actually present in the image.

<figure>
  <img src="{{ '/assets/img/blog/mechanistic-multimodal-alignment/alignment-diagnostic-ladder.png' | relative_url }}" alt="Four-stage diagnostic ladder for mechanistic multimodal alignment: reconstruction error, sparsity check, feature description match, and causal verification via steering or RelIE.">
  <figcaption><strong>From geometric fluency to causal grounding.</strong> Each stage eliminates a false positive from the previous check: low MSE can hide dense brute-force fitting, sparse codes can fire semantically wrong features, and even accurate residual-stream concepts may remain causally unused during decoding.</figcaption>
</figure>

### Early Misalignment and Mid-to-Late Convergence

Across all three metrics, Venhoff et al. observe a striking pattern: **visual representations do not align immediately after the linear adapter.** In early LLM layers, reconstruction error remains high and semantic match stays low, exposing a fundamental geometric mismatch between ViT outputs and early transformer blocks. Only in **middle-to-later layers** does $E_l$ drop sharply while sparsity tightens and semantic match surges.[^venhoff]

In other words, feeding projected ViT patches straight into layer 0 forces the early blocks of a frozen LLM to act as an ad-hoc cross-modal translator before genuine semantic integration begins.

### Beyond Text-Only Probes: Joint Multimodal SAEs

While text-only SAEs act as an elegant one-way yardstick, a wave of 2025 multimodal SAE methods extends sparse dictionary learning directly into joint vision-language spaces:

- **Vision-encoder steering:** training SAEs directly on visual encoders such as CLIP yields monosemantic visual latents that can cleanly steer downstream VLM outputs (e.g., LLaVA) without touching the LLM weights.[^clipsae]
- **Alignment filtering (`SAE-V`):** cross-modal feature weighting from multimodal SAEs can detect cross-modal inconsistency and filter misaligned training pairs intrinsically, reducing hallucinations without an external judge model.[^saev]
- **Shared concept dictionaries (`VL-SAE`, `MOSAIC`):** pairing modality-specific decoders with a unified sparse latent space—directly mirroring the crosscoder philosophy—grounds individual sparse features simultaneously to contiguous image patches and descriptive text phrases.[^vlsae]

## Time Axis: How Features Emerge Across Training

Knowing *where* alignment happens in a finished model is only half the picture. Equally important is knowing *when* internal features form during optimization, whether they stay stable, and when they begin to drive model behavior. Three complementary 2025 studies map out these dynamics in language pretraining.

### Initialization vs. Emergent Features and the ~1,000-Step Phase Transition

Ge et al. (*Evolution of Concepts in Language Model Pre-Training*, 2025) train temporal crosscoders across pretraining checkpoints and read out decoder column norms $\lVert W\_{\text{dec}, i}^\theta \rVert\_2$ as feature strength trajectories.[^ge2025] Three empirical findings stand out:

1. **Two distinct feature regimes:** *Initialization features* are already strong at step 0 (accidental patterns induced by random weights), suffer a sharp dip around ~128 steps as early gradients disrupt random structure, rebound briefly, and slowly decay. *Emergent features* begin near zero and rise steeply after roughly **1,000 steps**, accounting for the model's acquired knowledge.
2. **High persistence once formed:** Over 60% of emergent features remain active across the majority of subsequent checkpoints—showing both that learned concepts are durable and that crosscoders reliably track feature identity over time.
3. **A universal directional turning point:** Measuring pairwise cosine similarity of each feature's decoder vector $W\_{\text{dec}, i}^\theta$ across snapshots reveals a sharp geometric bend near **step 1,000**. Feature directions before and after step 1,000 are nearly orthogonal, after which directions stabilize and rotate only slowly—suggesting a clear transition from early statistical fitting to structured feature learning.

### Complexity-Ordered Emergence

Do models acquire simple patterns before abstract ones? Scoring 100 randomly sampled emergent features for conceptual complexity (1–5) reveals a clear positive correlation between complexity and peak-emergence step.[^ge2025] Case studies across canonical circuit families sharpen the hierarchy:

- **Previous-token features** (depending only on the immediately preceding token) emerge earliest, typically between **1,000 and 5,000 steps**.
- **Induction features** (in-context `A → B` pattern completion) and **context-sensitive features** (tracking document-level topics or registers) emerge substantially later, spanning **10,000 to 100,000 steps**.

### From Presence to Causal Importance and Non-Monotonic Depth

Two companion studies add crucial nuance to this picture:

- **Lifecycle and causality (`Crosscoding Through Time`, Bayazit et al., 2025):** Beyond emergence and maintenance, temporal crosscoders also capture feature *discontinuation* (concepts that form early and later fade). Crucially, Bayazit et al. introduce **Relative Indirect Effects (RelIE)** to pinpoint the exact checkpoint at which a tracked feature transitions from merely *present* in activations to *causally important* for downstream linguistic predictions.[^bayazit]
- **Time, Space, and Scale (`The Birth of Knowledge`, Sawmya et al., 2025):** Combining `AutoInterp` with their concept-mapping pipeline `EyeSee`, Sawmya et al. track domain knowledge across checkpoints, layers, and model sizes.[^sawmya] Formal, structured domains emerge earlier than looser world knowledge; capability emergence exhibits sharp scale thresholds (e.g., around 410M parameters); and along the spatial (layer) axis, concepts can activate in shallow layers, disappear in intermediate blocks, and **reactivate in deeper layers**—warning against overly simplistic "monotonic layer refinement" stories.

## Connecting the Two Axes for Next-Generation Multimodal Models

Placing layer-wise vision-to-language alignment next to training-time feature evolution highlights three open design questions for unified multimodal understanding and generation:

1. **Where should vision actually enter the transformer?**  
   If early LLM blocks reject projected ViT geometry and spend depth translating visual tokens into language space, standard bottom-layer linear adapters may be architecturally wasteful. Mid-layer cross-modal injection, deeper multimodal projectors, or native discrete tokenization (where visual tokens share a training objective from the start) can be tested directly with layer-wise SAE curves—comparing not just final benchmark accuracy, but how early and sparsely cross-modal convergence occurs.

2. **What happens during multimodal alignment training itself?**  
   Most current VLM interpretability studies inspect a single final checkpoint. Applying temporal crosscoders across *multimodal pretraining and alignment stages*—from projector warm-up through joint instruction tuning—would let us observe the multimodal analogue of the 1,000-step phase transition: when visual patches actually lock onto shared semantic latents, and whether certain recipes create modality-exclusive shortcut features that later drive hallucinations.

3. **Separating geometric overlap from causal grounding.**  
   A visual concept appearing cleanly in a middle-layer SAE is still only correlational evidence. Combining cross-modal crosscoders with causal probes like `RelIE`—while guarding against crosscoder capacity artifacts such as dense, polysemantic modality-exclusive features—offers a principled way to verify that a multimodal model genuinely *computes* with visual evidence rather than merely tolerating it in the residual stream.

Mechanistic interpretability will not replace large-scale multimodal benchmarks, but it changes what we can debug. Instead of treating cross-modal misalignment and hallucination as opaque end-to-end failures, SAEs and crosscoders let us localize them to specific layers, specific training transitions, and specific shared or decoupled features.

[^superposition]: For foundational dictionary-learning treatments of superposition and monosemantic features in language models, see Bricken et al., *Towards Monosemanticity* (Transformer Circuits, 2023) and Templeton et al., *Scaling Monosemanticity* (Transformer Circuits, 2024).
[^crosscoder]: Jack Lindsey et al., [*Sparse Crosscoders for Model Diffing*](https://transformer-circuits.pub/2024/crosscoders/index.html) (Transformer Circuits, October 2024). Subsequent 2025 work also highlights capacity-competition artifacts in crosscoder model diffing—where exclusive features can become denser and more polysemantic—motivating careful regularization when comparing streams.
[^venhoff]: Constantin Venhoff, Ashkan Khakzar, Sonia Joseph, Philip H. S. Torr, and Neel Nanda, [*How Visual Representations Map to Language Feature Space in Multimodal LLMs*](https://arxiv.org/abs/2506.11976) (arXiv:2506.11976, June 2025).
[^sparsity]: In Venhoff et al. (2025), Equation 2 writes $\lVert \text{SAE}\_l(V\_i) \rVert\_0$ as shorthand for the $\ell\_0$ norm of the encoder's sparse feature activation vector $f\_l(V\_i)$, normalized by dictionary size $d\_{\text{sae}}$; writing $\lVert f\_l(V\_i) \rVert\_0$ explicitly avoids confusion with the dense reconstructed vector $\hat{V}\_i$.
[^clipsae]: Recent 2025 studies applying SAEs to CLIP vision encoders show that intervening on sparse visual latents directly steers downstream VLM generations (such as LLaVA) without modifying the LLM backbone.
[^saev]: *SAE-V: Interpreting Multimodal Models for Enhanced Alignment* (arXiv, February 2025) leverages cross-modal SAE feature weighting to filter misaligned data and improve alignment stability without auxiliary judge models.
[^vlsae]: Late-2025 multimodal dictionary frameworks such as *VL-SAE* (distance-based unified concept encoding with modality-specific decoders) and *MOSAIC* (orthogonalized sparse autoencoders linking localized image regions to descriptive phrases) directly operationalize shared-latent cross-modal interpretability.
[^ge2025]: Xuyang Ge, Wentao Shu, Jia-Xing Wu, Yunhua Zhou, Zheng-Fu He, and Xi-Peng Qiu, [*Evolution of Concepts in Language Model Pre-Training*](https://arxiv.org/abs/2509.17196) (arXiv:2509.17196, September 2025).
[^bayazit]: Deniz Bayazit, Aaron Mueller, and Antoine Bosselut, [*Crosscoding Through Time: Tracking Emergence & Consolidation Of Linguistic Representations Throughout LLM Pretraining*](https://arxiv.org/abs/2509.05291) (arXiv:2509.05291, September 2025).
[^sawmya]: Shashata Sawmya, Micah Adler, and Nir Shavit, [*The Birth of Knowledge: Emergent Features across Time, Space, and Scale in Large Language Models*](https://arxiv.org/abs/2505.19440) (arXiv:2505.19440, May 2025).
