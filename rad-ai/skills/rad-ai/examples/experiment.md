# Example: Discriminating Experiments

Three short outcomes showing how an experiment governs the next decision.

## 1. Confirmed (technical feasibility)

```text
Question: Can SQLite FTS5 return prefix search results under 50 ms on 200k local notes?
Decision affected: Use built-in SQLite FTS5 vs introducing an external search daemon.
Cheapest discriminating observation: Generate 200k synthetic notes in a temp DB and time 20 prefix queries.
Success / failure condition: p95 <= 50 ms confirms FTS5; > 150 ms refutes it.
Budget: 15 minutes.
Observed result: p50 = 9 ms, p95 = 24 ms on 200k rows (index size 41 MB).
Decision and downstream constraints: Confirmed. Proceed with SQLite FTS5; enforce trigram/prefix tokenizer and WAL mode in storage outcome.
Prototype disposition: discard temp benchmark script.
```

## 2. Refuted (cancels unnecessary implementation)

```text
Question: Does the upstream webhook include a stable idempotency key on retries?
Decision affected: Rely on upstream header deduplication vs build payload-hash deduplication.
Cheapest discriminating observation: Replay two test webhook deliveries in staging and log raw headers.
Success / failure condition: Identical `X-Delivery-Id` on retry confirms; changing or absent header refutes.
Budget: 10 minutes.
Observed result: Retry emitted a brand-new `X-Delivery-Id` header on the same event payload.
Decision and downstream constraints: Refuted. Cancel header-based deduplication outcome; design idempotency around `(event_id, payload_sha256)`.
Prototype disposition: discard throwaway capture script.
```

## 3. Inconclusive (missing environment — no fabricated yes/no)

```text
Question: Does iOS Safari preserve focus across the custom bottom-sheet transition?
Decision affected: Ship custom sheet component vs native modal fallback.
Cheapest discriminating observation: Run the focus flow in iOS Simulator Safari.
Success / failure condition: Input retains focus without viewport jump confirms; lost focus refutes.
Budget: 20 minutes.
Observed result: No iOS Simulator runtime installed on this Linux CI host.
Decision and downstream constraints: Inconclusive. Technical desktop/Android outcomes may proceed, while iOS sheet decision remains open until verified on an iOS host.
Prototype disposition: keep isolated spike branch until iOS check runs.
```
