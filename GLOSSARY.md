# Personal OS

Personal applications and reusable libraries for one owner. This vocabulary separates safe verification from actions affecting live systems or real personal data.

## Language

**Check**:
A verification activity that may use temporary or disposable data but has no live deployment, publication, delivery, or mutation of live systems or real personal data, directly or through its dependencies.
_Avoid_: Operation, live action

**Operation**:
An explicitly invoked action that deploys, publishes, delivers, or mutates live systems or real personal data; it is never a dependency of a **Check**.
_Avoid_: Check, verification

**Change report**:
What Crapper, Dryer and Mutator say about the functions changed since a base commit. Its findings are advice that each need an answer; it is never a **Gate**.
_Avoid_: Quality gate, score, lint

**Owner**:
The single person Personal OS serves and the only one who can approve an **Operation**.
_Avoid_: User, admin

### Vault

**Vault**:
The **Owner**'s one Obsidian notes collection, synced across all of the **Owner**'s devices.
_Avoid_: Notes, workspace

**Real vault**:
The **Vault** itself, as opposed to synthetic or disposable test data; any access to it is an **Operation**.
_Avoid_: Production vault, live notes

**Disposable vault**:
A separate, invented vault used to rehearse sync behavior, sharing no storage, keys or passphrase with the **Real vault**.
_Avoid_: Test vault, staging

**Vault backup**:
A restic repository in its own S3 bucket, holding at most seven days of plain-file snapshots of the **Real vault**; it is independent of sync, so a bad sync cannot overwrite it.
_Avoid_: Sync bucket

### Rollout

**Gate**:
A named set of evidence that must exist before a rollout stage may start; an unmet **Gate** blocks the stage, and nobody waives one silently.
_Avoid_: Checklist, milestone

**Remote host**:
The **Owner**'s single always-on machine running OpenCode, reachable only from the **Owner**'s private network.
_Avoid_: Server, cloud box, VPS
