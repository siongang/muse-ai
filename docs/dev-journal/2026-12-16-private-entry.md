# 2026-12-16 Private piano entry

The staging audit found that Next's development rewrite could truncate a large upload and apply a shorter timeout than the audio conversion budget. For the single-tester topology, one loopback Caddy listener authenticates every application path and sends same-origin API traffic directly to the private FastAPI listener. An SSH local forward carries traffic off-device. The [staging runbook](../PRIVATE_STAGING.md) owns the configuration and verification steps.
