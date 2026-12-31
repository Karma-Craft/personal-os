// Every concern of the stack, one module each. A module registers its resources
// when imported, except the budgets below; stack.test.ts lists them all.
import "./account-alerts";
import "./alert-test";
import { createAlertTopicPolicy } from "./alerts";
import "./audit-trail";
import { createBudgets } from "./budgets";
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

// The imports above run first, so every alert publisher is in by now.
const topicPolicy = createAlertTopicPolicy();
createBudgets(topicPolicy);
