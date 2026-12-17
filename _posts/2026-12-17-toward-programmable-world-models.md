---
title: "Toward Programmable World Models"
subtitle: "Why video generation alone is not a simulator—and what an early hybrid route teaches us about the next generation of world models."
description: "Research notes from our survey on programmable world models: persistent state, the rendering scaffolding paradox, fault-attributable evaluation, and open questions for next-generation world models."
date: 2026-12-17
authors: Yihang Du
tags:
  - World Models
  - Survey
lang: en
cover: /assets/img/blog/programmable-world-models/state-and-offscreen.png
cover_alt: "What a world state must retain: hidden status, rule progress, joint pose for contact, and off-screen boulder motion tested upon re-interaction."
cover_caption: "What a world must retain outside the frame: hidden attributes, contact-relevant geometry, and off-screen motion whose state governs the next interaction."
math: true
cite: true
---

Rapid progress in video generation is gradually turning passive clip generators into interactive visual worlds that respond continuously to actions. As agent research shifts from static data toward learning through interaction, it is tempting to treat these interactive video models as ready-made simulators for planning and training.

Yet plausible video alone is not a reliable simulator. Consider an agent that locks a door, turns away, and looks back. The door looks identical to how it looked before, yet pulling it should now fail. Nothing in the pixels records the lock; the model has to store that fact outside the frame and consult it when the agent acts.

<div class="callout">
  <span class="callout-title">Context</span>
  <p>This note distills the main thesis and design reflections from our survey, <em>Toward Programmable World Models: State, Dynamics, and Rendering Beyond Video Generation</em> (<a href="https://freedomintelligence.github.io/Awesome-Code-World-Model/" target="_blank" rel="noopener">Project Page</a> · <a href="https://github.com/FreedomIntelligence/Awesome-Code-World-Model" target="_blank" rel="noopener">Curated Paper List</a>).</p>
</div>

## Why Implicit Pixels Break Down

When a video model operates alone, one backbone has to remember past events, predict the effects of actions, and render every pixel. Evaluations reveal three recurring failures under this setup:

- **Revisit drift:** geometry and appearance gradually warp when the camera returns to an earlier place, with long-horizon consistency on benchmarks such as WBench-Long falling from 82.52% at two minutes to 19.39% after ten minutes.[^longwm]
- **Stalled off-screen evolution:** occluded objects and off-screen processes stop advancing consistently once they leave the field of view—illustrated in the rolling-boulder test at the top of this post, where the same fixed-reach push hits a stationary boulder but falls short of one that kept rolling off screen.
- **Hidden-state aliasing and opacity:** models miss sharp physical thresholds and predict identical outcomes for visually identical frames whose hidden states differ.[^aliasing] Worse, failures are rarely inspectable: in an audit of 163 world-model implementations, only six let users query physical parameters or inspect objects other than the controlled agent at runtime.[^gentosim]

Two major lines of work try to close these gaps while keeping the world implicit. *View-memory and panoramic video models* retrieve earlier views or camera-indexed geometry so revisited rooms look consistent—but remembering how a room looked does not establish what happened in it while the camera was away. *Latent world models* (such as DreamerV3 and V-JEPA 2-AC) instead predict compact learned features and plan in feature space; this avoids spending capacity on unpredictable pixels, yet jointly trained encoders and predictors can still learn shortcut features that ignore physically decisive changes, and they expose no direct way to edit an entity or insert a rule.

## An Emerging Early Route: Programmable World Models

In response, a fast-growing line of work keeps key world state or executable rules explicit at runtime while delegating visual synthesis to a generative renderer. We survey this family as **programmable world models**. Unlike offline code-to-video pipelines whose output is a finished clip, a programmable world model keeps an explicit state across steps that later actions read, update, and in some systems directly edit.

Comparing programmable systems against implicit and latent ones gives four complementary model families:

| Model Family | What Persists | How State Updates | Primary Bottleneck |
| --- | --- | --- | --- |
| **Implicit Video** | Frame history, KV caches, view banks | Implicit in video backbone | Off-screen evolution & revisit drift |
| **Latent** | Compact learned features | Learned latent predictor | Opaque state; shortcut features |
| **Explicit-State Learned** | Shared 3D/4D or typed entity records | Learned dynamics over explicit state | Transition error & schema coverage |
| **Program-Backed** | Entity tables, rule graphs, 3D proxies | Executable code or physics engine | Authoring brittleness & proxy leakage |

Programmable world models make up the last two rows: *program-backed world models* (including Code World Models and engine-backed hybrids) execute state transitions in code or a physics engine and pass structural cues to a conditional video model, while *explicit-state learned simulators* (such as PlayGen2, MASS, and Agora-2) learn how stored object or scene records evolve independently of the camera.

To analyze all four families in one vocabulary, we separate per-step execution from slower rule changes via **fast and slow update loops**:

```python
# Fast loop (runs at every interaction step t)
s_tilde = F_k(s_t, a_t)                  # 1. dynamics proposes provisional state
c_next  = Pi(s_tilde, v_next)            # 2. compile camera-specific cues
o_next  = R_theta(c_next, h_t, r_t)      # 3. neural renderer draws frame
s_next  = Gamma(s_tilde, Phi(o_next), F_k)  # 4. writeback gate commits state

# Slow loop (event-driven, increments rule version k -> k + 1)
F_next  = M(F_k, history, external_evidence_or_edit)
```

Splitting the loop makes an otherwise fuzzy problem concrete. Suppose the stored state records `door.locked = true` and `items = []`, while the renderer casually draws a brass key on a nearby table. If a key appears out of nowhere, the **fast loop's writeback gate $\Gamma$** decides whether that key enters `s_next` or remains visual-only. If pulling a locked door keeps succeeding despite the lock, the **slow loop $\mathcal{M}$** must revise the rule $F_k \to F_{k+1}$ itself.

## Where Hybrid Designs Actually Break

Adding an explicit backend does not give you a clean simulator for free. Two bottlenecks stand out once you look closely at current implementations.

### The Scaffolding Paradox in Rendering

To steer a generative renderer $R_\theta$ from explicit state $\tilde{s}\_{t+1}$, a condition compiler $\Pi$ must project state into camera-aligned cues $c\_{t+1}$—anything from sparse 3D bounding boxes to dense untextured meshes and G-buffers. Intuitively, denser cues should always help. In practice, they expose a sharp tension.

<figure>
  <img src="{{ '/assets/img/blog/programmable-world-models/scaffolding-paradox.png' | relative_url }}" alt="The Scaffolding Paradox: sparse boxes allow video priors to override dynamics while dense flat-RGB surfaces leak synthetic shading into the final video.">
  <figcaption><strong>The Scaffolding Paradox.</strong> Sparse proxies let video priors hallucinate actions that never happened in the simulator, whereas dense flat-RGB renders leak synthetic color and matte shading into the generated video. Decoupling geometry from appearance cues mitigates—but does not yet eliminate—this trade-off across deformable and fluid physics.</figcaption>
</figure>

When conditioning is too sparse (boxes or coarse layouts), the video backbone can override the simulator: in SimPWM, freezing a rigid object while a robot arm replays a recorded lift still causes video backbones to hallucinate a successful pickup.[^simpwm] When conditioning is made dense with flat-shaded RGB renders, adherence improves—but synthetic proxy colors and plastic shading leak directly into the output (up to 64.17% source-color leakage under conflicting appearance prompts in WorldDraft).[^worlddraft]

### Writeback and Live Rule Revision

A second gap sits on the return path from frames and edits back to rules. Most program-backed systems still run open-loop ($\Gamma$ simply passes $\tilde{s}\_{t+1}$ through), so details invented by the renderer never become interactive. Conversely, admitting extracted visual details $\Phi(o\_{t+1})$ without physical verification turns rendering hallucinations into permanent world bugs.

Even when a coding agent edits rules directly via $\mathcal{M}$, current editing remains fragile: 3DCodeEdit drops from 82.9% accuracy on single-parameter tweaks to 24.6% on structural edits, and IGMBench reports below-50% joint visual consistency for newly added assets.[^editing] Keeping edits local, validating hot-swapped rules, and preserving consistency across save/load boundaries remain largely unsolved.

## Evaluating Worlds Beyond Pixels

If you only score generated pixels $o_{1:T}$, you cannot tell whether an error came from wrong state $s_t$, broken dynamics $F_k$, dropped conditioning cues $\Pi$, renderer hallucination $R_\theta$, corrupted writeback $\Gamma$, or the judge itself.

Empirical diagnostics confirm how severe this blind spot is. In Bakshi's interactive web-world WorldBench, VLM screenshot judges and LLM code judges disagree on roughly 32% of required checks.[^worldbench] In WorldState-Bench, pairing identical opening frames with different hidden backend states yields only 32% paired rule compliance for prompted video models, rising to 64% with structured conditioning and 92% under explicit deterministic execution.[^aliasing]

<figure>
  <img src="{{ '/assets/img/blog/programmable-world-models/benchmark-coverage.png' | relative_url }}" alt="Benchmark coverage across three evidence channels and a missed-grasp false-pickup fault-attribution walkthrough.">
  <figcaption><strong>Evidence channels and layer-level fault attribution.</strong> (a) Existing suites cluster heavily in pixel readouts $o_t$, leaving live writeback $\Gamma$ and matched closed-loop policy evaluation sparsely covered. (b) When a missed grasp still renders as a pickup, isolating whether $s_t$, $R_\theta$, $\Gamma$, or policy ranking $\pi$ failed requires probing each boundary directly.</figcaption>
</figure>

This leads to a simple **fault-attribution rule**: when two layers can produce the same observed record, report only their combined score; blame a single layer only after inspecting its boundary directly or holding its upstream inputs fixed.

It also clarifies how to compare across model families without comparing apples to oranges. A decoder-free latent planner has no pixel quality metric, a closed platform hides its state trace, and a program-backed simulator may receive privileged rules an implicit video model never saw. Fair cross-family benchmarks therefore start from a shared task, observation interface, action budget, and external reference—and explicitly mark missing internal readouts as *inapplicable*, *inaccessible*, or *unreported*.

## Guiding the Next Generation

Programmable world models are best viewed as **an early architectural route rather than a settled endpoint**. Game engines have always maintained explicit state and rules, yet they rely on hand-authored assets and logic—and Sutton's Bitter Lesson reminds us that hand-crafted structure rarely beats methods that scale with computation.[^bitter]

Systematically organizing and reflecting on this early route alongside implicit video and latent models sharpens two enduring questions for the next generation of world models:

1. **What must remain explicit at runtime?** Will durable simulators keep an addressable 3D/4D or entity state alongside learned dynamics at inference time, or will simulator-enforced physical structure be distilled into neural weights during training and dropped at deployment? Answering this requires matched-budget comparisons on real decision tasks, not just visual rollouts.
2. **How can agents and world models evolve together?** Self-revising prototypes are beginning to patch rules or calibrate physical parameters from errors, yet an agent searching over policies will happily exploit any flaw in an uncalibrated simulator. Closing the loop safely demands external verification—separating self-consistent hallucination from predictions that actually hold up in reality.

Across every architecture we surveyed, the decisive test remains the same: whether a predicted action outcome holds up in the environment the model is meant to represent.

---

[^longwm]: WBench-Long reports spatial-temporal consistency falling from 82.52% at 2 minutes to 19.39% at 10 minutes during long-horizon exploration.
[^aliasing]: WorldState-Bench pairs identical initial observations with different hidden backend states (32% paired compliance for prompted video models vs. 64% with structured conditioning vs. 92% with explicit execution); see also The Flip Test and StateAliasBench.
[^gentosim]: Wang et al., *From Video Generators to World Simulators* (GenToSim audit of 163 implementations).
[^simpwm]: SimPWM freezes a simulated rigid object while an arm replays a recorded lift, showing video renderers hallucinating motion despite unchanged simulator state.
[^worlddraft]: WorldDraft evaluates 432 paired 4D trajectory drafts across representation densities, exposing the adherence vs. source-color leakage trade-off (up to 64.17% leakage under conflicting appearance).
[^editing]: 3DCodeEdit (82.9% single-parameter vs. 24.6% structural edits) and IGMBench (110 Minecraft/Terraria modding tasks, <50% joint visual consistency for added assets).
[^worldbench]: Bakshi's interactive web-world WorldBench compares single-channel VLM screenshot judges against LLM code judges across required behavioral checks.
[^bitter]: Rich Sutton, [*The Bitter Lesson*](http://www.incompleteideas.net/IncIdeas/BitterLesson.html) (2019).
