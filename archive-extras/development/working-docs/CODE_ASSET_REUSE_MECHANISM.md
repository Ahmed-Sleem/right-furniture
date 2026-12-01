# The Code & Asset Reuse Mechanism — General Development Execution Rules

## Purpose

Use the **Code & Asset Reuse Mechanism** for any software development, engineering, or technical implementation task to prevent unnecessary coding from scratch and to ensure faster, higher-quality, and more reliable results.

The core idea is to leverage existing, battle-tested code, components, templates, building blocks, and open-source projects wherever possible—adapting and integrating them cleanly into our project—so that original development effort is reserved strictly for the unique, custom parts that do not already exist online.

---

## General Rule

**Do NOT start developing from scratch.** Starting from scratch when reusable assets already exist is an inefficient and error-prone approach.

Instead, follow a disciplined workflow: deeply understand the project first, conduct an exhaustive multi-angle search for existing code and assets, carefully study and verify what you find, extract and adapt the exact code needed, integrate all parts seamlessly, and write original code **only** for the gaps that cannot be filled by existing resources.

Follow the process below.

---

## 1. Deeply Understand the Project Before Searching

Before searching for or reusing any code or assets:

1. **Read and Analyze Everything:** Read all project requirements, specifications, architecture notes, rules, and constraints thoroughly.
2. **Eliminate Vision Gaps:** Make sure there are no unclear requirements, missing features, ambiguous workflows, or unstated assumptions. If anything about the project vision is unclear, ask the user for clarification before proceeding.
3. **Define Exact Needs:** Break down the project into clear technical requirements, features, UI/UX elements, backend logic, data structures, and integrations so you know *exactly* what components and building blocks you need to search for.
4. **Do Not Search Prematurely:** Do not start pulling random code or repositories before having a complete, crystal-clear understanding of the target project.

---

## 2. Conduct an Extensive, Multi-Angle Search

Once the project is fully understood, perform a deep and patient search across the web before writing code:

1. **Explore Diverse Sources:**
   * **GitHub & Code Repositories:** Search GitHub thoroughly for full repositories, starter templates, boilerplate projects, and isolated modules.
   * **Frontend & UI Libraries/Registries:** Search component registries, design systems, template marketplaces, and UI showcases (e.g., shadcn/ui, Tailwind blocks, CodePen, open-source UI kits).
   * **Backend & Infrastructure Resources:** Search open-source backend templates, API starters, authentication/database modules, and microservice patterns.
   * **Niche & AI-Specialized Platforms:** Search platforms tailored to the specific domain (e.g., Hugging Face, LangChain/LlamaIndex hubs, specialized AI agent repos, domain-specific open-source tools).
2. **Use Multiple Search Strategies:**
   * **Similar Complete Projects:** Search for end-to-end projects that solve a similar problem and can be modified or stripped down to fit our needs.
   * **Component-by-Component Search:** Search for one specific feature, module, or UI component at a time.
   * **Cross-Domain Component Extraction:** Search for completely different projects that happen to implement a specific component or mechanism we need, so we can extract just that part.
   * **Vary Keywords & Angles:** Take your time and try different search terms, synonyms, architectural patterns, and tech stack combinations until you are confident no major existing asset was missed.

---

## 3. Evaluate, Compare, and Select the Best Assets

When you find existing projects, components, or codebases:

1. **Compare Multiple Options:** Often, more than one component or repository will solve the same problem. Compare them based on code quality, simplicity, maintainability, completeness, and compatibility with our project.
2. **Decide or Escalate:**
   * If one option is clearly superior and fits the project seamlessly, select it.
   * If multiple options have meaningful trade-offs and the best choice is uncertain, **ask the user** to make or confirm the decision.
3. **Check Tech Stack Alignment:**
   * Prioritize assets that match our project's tech stack, frameworks, and conventions.
   * If the best available asset is in a **different tech stack, language, or framework** (requiring either a port/translation or a stack adjustment), **inform the user and get explicit confirmation** before proceeding.
4. **Source & Attribution Tracking (User-Confirmed):**
   * Do not let licensing concerns block research or prototyping—publicly available code is there to be studied and utilized.
   * Keep track of the source URLs/repositories for all reused code.
   * When appropriate, prepare to document these sources in a dedicated attribution/credits file inside the project repository—**however, always ask the user for confirmation before creating or finalizing that file**, as the project may be a quick demo, prototype, or personal tool where attribution files are unnecessary.

---

## 4. Study the Assets Carefully Before Taking Anything

**Reusing does NOT merely mean installing a rigid, pre-made black-box package or library.** While importing a library works in some cases, true reuse primarily means **taking the actual source code, understanding it, adapting it to fit our project, and integrating it directly into our codebase.**

Before copying any code into the project:

1. **Inspect the Source Code Thoroughly:** Read and study the published files carefully to understand how the asset works internally.
2. **Separate What to Take, Leave, and Edit:**
   * **Take:** Identify the exact files, functions, styles, and logic our project actually needs.
   * **Leave:** Discard bloated, irrelevant, over-engineered, or unused features from the source repository so our project stays clean.
   * **Edit:** Identify every place where variable names, API endpoints, state management, styling, types, or business logic must be modified to match our project.
3. **Verify the Asset's Behavior:**
   * Before relying on a reused component, verify that it actually works as expected.
   * **Systematic Verification:** Inspect logic paths, edge cases, dependencies, and automated tests (if available).
   * **Manual Verification:** Run, trace, or manually test the component's behavior to confirm reliability.
   * **Preferably Perform Both:** Combine systematic inspection with manual verification whenever possible.

---

## 5. Adapt and Integrate Cleanly

Once the asset is studied and verified:

1. **Adapt to Project Conventions:** Refactor and adjust the copied code so its naming conventions, folder structure, styling, error handling, and data flow match the rest of our project natively.
2. **Ensure Seamless Interoperability:** Verify that all reused components, adapted modules, and existing project parts communicate and work together without conflicts, broken imports, or mismatched data formats.
3. **Avoid Blind Copy-Pasting:** Never paste raw, unadapted code that introduces dead dependencies, conflicting styles, or broken assumptions from its original repository.

---

## 6. Build From Scratch Only What Does Not Exist

After gathering and integrating all available external assets:

1. **Identify the True Gaps:** Clearly isolate the specific features, glue logic, or custom business rules that could not be found online.
2. **Focus Effort on Original Value:** Dedicate your custom coding effort exclusively to these remaining parts—the unique core of the project—taking the shortest, smartest path for everything else.

---

## 7. Final Integration & Readiness Review

Before considering any implementation complete:

1. **End-to-End Verification:** Test the entire integrated system to confirm that reused components and custom-written code work together smoothly.
2. **Cleanliness Check:** Ensure no leftover unused files, broken references, or unadapted boilerplate remain from the source repositories.
3. **Confirm Readiness:** Verify that all user requirements are met, any stack changes or attribution file questions have been confirmed with the user, and the codebase is clean, consistent, and ready.

---

## Core Principle

**Never reinvent the wheel.** Spend your energy understanding the problem, finding the best existing building blocks, studying and adapting them with precision, and writing original code only where true innovation or customization is required:

**deep project understanding → exhaustive multi-angle search → careful study & selection → user confirmation on stack/choices → surgical extraction & adaptation → thorough verification → custom coding only for true gaps → seamless final integration.**