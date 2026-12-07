# Agent integration

The running API currently disables chat. The endpoints under `/api/chat` are unavailable while the agent is being reworked.

The conversational assistant orchestrates the same services used by normal UI actions. It explains saved evidence and requests background work. [API.md](API.md) owns the processing flow and [ARCHITECTURE.md](ARCHITECTURE.md) owns layer boundaries.

## Existing components

AgentExecutor runs the tool loop through ToolRegistry and LLMClient. SessionService retains conversation history and source/project context. The tools are separate_stems, convert_to_midi and get_job_status. Processing tools accept input_artifact_id and return job identity/status immediately. They must not call providers or model libraries.

## Contract and current gaps

A tool schema must match execute arguments and the backend capability contract. Validate project scope, requested parameters and actual availability through services. The HTTP endpoint validates the effective provider, but does not persist the resolved default; provider pinning and enqueue-failure handling are held work. Agent tools create/enqueue separately. The central submission-service issue closes that gap. The conversion tool still describes CSV and inferred tempo although the working-tree result is versioned JSON and MIDI tempo is an export setting. Update those descriptions with the service integration.

Unsupported capabilities return status unavailable. Explanations use native or documented heuristic confidence when present and disclose uncertainty. Missing confidence does not mean an inaccurate or accurate result. A future passage read service will accept the selected result revision and time range, return supporting note IDs/timestamps and enforce access. An LLM should not invent unavailable chord or beat analysis.

## Validation

Verify tool schema versus signature, both successful and unavailable calls, artifact-backed inputs, scoped job lookups and output artifact IDs. Compare HTTP and agent behavior under changed defaults and a broker outage. A chat session holding a foreign artifact ID must not bypass authorization. Keep real inference outside the fast tool suite.
