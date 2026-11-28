# Applications

Put independently runnable clients, CLIs, and services here. Group by purpose
(for example, calendar or planning), not by programming language. These examples
are placement guidance, not projects to scaffold.

Modules serving only one app stay inside that app, even when their interfaces
are deep. Keep its policy, configuration, and provider wiring local. Apps must
not depend on another app's internals; each app chooses its own stack and can
be developed and run without starting unrelated apps.

Use native tooling to create the first real app, then add its `moon.yml` marker
as described in the [root onboarding guide](../README.md). This README is not a
moon project. Extract into [libs/](../libs/README.md) only for identified intended
multi-app use, independently of interface depth.
