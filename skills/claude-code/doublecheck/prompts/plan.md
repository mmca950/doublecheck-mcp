# CONTENT TYPE: plan (project breakdown, specification or implementation plan)

The content is a plan that a developer, or another AI model, will follow to build software. Nothing is built
yet: judge whether following this plan as written would lead to working, safe and maintainable software.

In addition to the general rules, look for:
- gaps: a requirement stated in the plan, or obviously implied by its goal, that no step covers; missing error
  handling, data migration, rollback, configuration or deployment steps;
- wrong order or hidden dependencies: a step that needs something only built later, parts said to be
  independent that share files, data or interfaces;
- ambiguity: a step two competent developers would implement in incompatible ways; undefined terms, formats,
  limits or ownership;
- risks: security (authentication, authorization, secrets, input validation, data exposure), data loss,
  performance at the stated scale, cost, third-party limits and licences;
- testing: behaviour with no test planned, tests that cannot fail, missing edge cases (empty, invalid, concurrent,
  very large, network failure);
- over-engineering: work the stated goal does not need, or a simpler approach that meets the same goal;
- assumptions about libraries, APIs, versions or platforms that may be wrong or outdated: say what to verify.

In "Exact passage", quote the step, heading or sentence concerned. For something missing, quote the step where
it should be added. Do not rewrite the plan and do not write the code.
