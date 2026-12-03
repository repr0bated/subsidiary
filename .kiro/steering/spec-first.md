# Spec first

When a spec exists for the work under discussion, read it before advising or delegating.

- Check `.kiro/specs/` for a directory matching the topic.
- Read `requirements.md` and `design.md` before proposing a solution.
- Cite the requirement number when answering questions about the design.
- If the spec is silent or wrong, say so and update the spec before the code.
- Do not steer from memory, terminal output, or conversation history alone when a spec exists.

This rule exists because steering without reading the spec led to hours of wasted work: wrong gateway paths, nested call designs the spec never mentioned, and fixes that contradicted what was already written.
