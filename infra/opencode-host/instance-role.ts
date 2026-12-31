// What the host itself may do in AWS: Session Manager, the way in when
// Tailscale fails, and the CloudWatch agent's metrics. Nothing else, and no
// AWS-managed policy, because those allow far more.
import * as AWS from "@pulumi/aws";

const role = new AWS.iam.Role("opencode-host", {
  assumeRolePolicy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Principal: { Service: "ec2.amazonaws.com" }, Action: "sts:AssumeRole" },
    ],
  }),
});

new AWS.iam.RolePolicy("opencode-host", {
  role: role.id,
  policy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "SessionManager",
        Effect: "Allow",
        Action: [
          "ssm:UpdateInstanceInformation",
          "ssmmessages:CreateControlChannel",
          "ssmmessages:CreateDataChannel",
          "ssmmessages:OpenControlChannel",
          "ssmmessages:OpenDataChannel",
        ],
        Resource: "*",
      },
      {
        Sid: "CloudWatchAgentMetrics",
        Effect: "Allow",
        Action: "cloudwatch:PutMetricData",
        Resource: "*",
        Condition: { StringEquals: { "cloudwatch:namespace": "CWAgent" } },
      },
    ],
  }),
});

export const instanceProfile = new AWS.iam.InstanceProfile("opencode-host", { role: role.id });
