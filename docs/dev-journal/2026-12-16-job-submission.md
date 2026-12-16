# Share job submission across HTTP and agent tools

[MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools)

JobService validates the project, artifact type and ownership, capability parameters, and configured provider. It commits the job with the effective provider key before publishing the task. If publishing raises, a conditional update marks a still-queued job as failed. Clients can use the recorded error to resubmit once the broker recovers. A job already advanced by a worker retains its current status.

The provider catalog supplies descriptions and lightweight installation probes to discovery and submission. The worker registry uses the same catalog to load the adapters. Package and checkpoint presence establish local availability for submission. The worker still checks the runtime and verifies Transkun checkpoint integrity at load time. Worker resolution retains the default fallback for older jobs without a recorded provider key.

The agent routes remain disabled. Direct calls to the existing tools resolve projects through source artifacts and use the same submission service. Atomic worker claims, ambiguous broker delivery, and recovery after process exit during publication remain lifecycle concerns for MUS-10.
