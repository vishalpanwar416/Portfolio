# Guide backlog

The scheduled "publish-guide" job takes the first unchecked topic, writes it as
`content/guides/<slug>.html` (rules in `README.md`), ticks it here in the same commit and
pushes. Reorder, add or delete lines freely; a topic must not repeat the search intent of
an existing guide.

Format: `- [ ] slug | category | what the reader searched for`

## Queue

- [ ] design-job-scheduler | System design | designing a distributed cron / job scheduler that runs each job once
- [ ] opentelemetry-tracing-setup | DevOps & cloud | adding OpenTelemetry tracing to a Go or Node.js service
- [ ] multilingual-seo-hreflang | Next.js & SEO | hreflang and multilingual SEO for a Next.js site
- [ ] design-audit-log | System design | designing an audit log that is complete, tamper-evident and queryable
- [ ] nextjs-image-optimization | Next.js & SEO | optimising images in Next.js (sizes, formats, LCP image, CDN)
- [ ] design-leaderboard | System design | real-time leaderboard with Redis sorted sets and a database of record
- [ ] api-versioning-strategies | Backend | versioning a public or mobile-facing API without breaking clients
- [ ] postgresql-backup-restore | DevOps & cloud | PostgreSQL backups, point-in-time recovery and testing restores
- [ ] llm-streaming-responses | Gen AI | streaming LLM responses to the browser (SSE, backpressure, cancellation)
- [ ] sitemap-robots-best-practices | Next.js & SEO | sitemaps and robots.txt that help indexing, with common mistakes
- [ ] design-feature-flags | System design | designing a feature flag system (evaluation, rollout, kill switches)
- [ ] kubernetes-autoscaling-hpa | DevOps & cloud | autoscaling on Kubernetes with HPA, custom metrics and KEDA
- [ ] nextjs-authentication-options | Next.js & SEO | choosing authentication for a Next.js app (Auth.js, Clerk, Firebase, custom)
- [ ] design-event-driven-architecture | System design | event-driven architecture with an outbox, idempotent consumers and replays
- [ ] terraform-state-and-modules | DevOps & cloud | organising Terraform state, environments and modules for a small team
- [ ] local-embedding-models | Gen AI | choosing and self-hosting embedding models
- [ ] core-web-vitals-local-business | Next.js & SEO | making a small business website fast (Core Web Vitals without a rebuild)
- [ ] design-search-autocomplete | System design | designing search autocomplete / typeahead
- [ ] sending-webhooks-reliably | Backend | sending outgoing webhooks reliably (retries, signing, ordering, dead letters)
- [ ] secrets-management-kubernetes | DevOps & cloud | managing secrets on Kubernetes (External Secrets, Sealed Secrets, cloud secret managers)
- [ ] ai-voice-agent-architecture | Gen AI | architecture of an AI phone or voice agent (STT, LLM, TTS, latency)
- [ ] programmatic-seo-without-thin-content | Next.js & SEO | building many SEO pages from data without thin or duplicate content
- [ ] structured-logging-go | Backend | structured logging in Go with slog (fields, levels, request IDs)
- [ ] cloudflare-in-front-of-api | DevOps & cloud | putting Cloudflare in front of an API (caching, WAF, rate limits, tunnels)
- [ ] speed-up-ci-pipeline | DevOps & cloud | making a slow CI pipeline fast (caching, parallelism, test splitting)
- [ ] design-realtime-dashboard | System design | real-time analytics dashboard (ingest, pre-aggregation, push updates)

## Done

- [x] design-booking-system | System design | prevent double booking in a booking or reservation system (locks, constraints, holds)
- [x] rest-vs-graphql-vs-grpc | Backend | choosing REST, GraphQL or gRPC for a new API
- [x] kubernetes-requests-limits | DevOps & cloud | setting Kubernetes CPU and memory requests and limits without OOM kills or throttling
- [x] rag-chunking-strategies | Gen AI | how to chunk documents for RAG (size, overlap, structure-aware, evaluation)
- [x] nextjs-caching-explained | Next.js & SEO | how caching works in the Next.js App Router and how to make data fresh
- [x] kafka-vs-rabbitmq-vs-sqs | Backend | choosing Kafka, RabbitMQ or SQS for a message queue
- [x] prompt-injection-defense | Gen AI | protecting an LLM app or agent from prompt injection
- [x] postgresql-connection-pooling | Backend | PostgreSQL connection pooling with PgBouncer and app pools (too many connections)
- [x] canary-vs-blue-green-deployment | DevOps & cloud | canary vs blue-green vs rolling deployments
- [x] fine-tuning-vs-rag | Gen AI | when to fine-tune an LLM and when RAG or prompting is enough
- [x] fix-n-plus-one-queries | Backend | finding and fixing N+1 queries in ORMs and hand-written SQL
- [x] whatsapp-ai-chatbot-business | Gen AI | building a WhatsApp AI assistant for a business (Cloud API, RAG, handover to humans)
- [x] postgresql-vs-mongodb | Backend | PostgreSQL vs MongoDB for a new product
- [x] design-inventory-system | System design | inventory and stock reservation that never oversells
