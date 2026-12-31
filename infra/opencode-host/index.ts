// Every concern of the stack, one module each. A module registers its resources
// when imported; stack.test.ts lists them all.
import "./account-alerts";
import "./alert-test";
import "./audit-trail";
import "./budgets";
import "./dns-firewall";
import "./generated-secrets";
import "./host-alarms";
import "./host-device";
import "./instance-role";
import "./network";
import "./region-defaults";
import "./snapshot-alarms";
import "./snapshots";

export { instanceId, publicIp } from "./host";
