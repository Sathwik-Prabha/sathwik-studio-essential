# Security

Use the repository's private vulnerability reporting option if available. If it is unavailable, request a private contact from the maintainer without disclosing technical details publicly. Do not post private files, credentials or exploit details in issues.

Include the version or commit, browser, OS, impact and a minimal synthetic example. Check the latest revision before reporting. A report does not require a live deployment.

Treat input as untrusted. PDF processing is not sanitization. Use trusted documents and inspect downloads before sharing. Parsing budgets and timeouts constrain some workloads but cannot cap all browser or decoder memory. See [limits](docs/limits.md).

Serve only the prepared dist directory. Apply the response policies in public/_headers on a host that supports them or configure equivalent headers. Check the actual HTTPS responses, CSP, MIME types, local worker startup, subpath and cache behaviour before making a site public. Do not expose the development server.
