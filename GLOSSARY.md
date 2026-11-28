# Personal OS

Personal applications and reusable libraries for one owner. This vocabulary separates safe verification from actions affecting live systems or real personal data.

## Language

**Check**:
A verification activity that may use temporary or disposable data but has no live deployment, publication, delivery, or mutation of live systems or real personal data, directly or through its dependencies.
_Avoid_: Operation, live action

**Operation**:
An explicitly invoked action that deploys, publishes, delivers, or mutates live systems or real personal data; it is never a dependency of a **Check**.
_Avoid_: Check, verification
