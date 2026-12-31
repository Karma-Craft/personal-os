// Private values. This repository is public, so they live in the 1Password vault
// "Cloud Services", never in code or tests. The host can't read that vault.
import * as OnePassword from "@1password/pulumi-onepassword";
import * as Pulumi from "@pulumi/pulumi";

const title = "opencode-host settings";
const vault = OnePassword.getVaultOutput({ name: "Cloud Services" }).uuid;
const item = OnePassword.getItemOutput({ vault, title });

/**
 * Reads one field of the "opencode-host settings" item by its label. The value
 * is a Pulumi secret, so previews hide it and state encrypts it.
 */
export function setting(label: string): Pulumi.Output<string> {
  return Pulumi.secret(item.apply(({ sections }) => findSetting(sections, label)));
}

/**
 * Reads the username or password of a "Cloud Services" item, as a Pulumi
 * secret. A blank one stops Pulumi: a provider would replace it with whatever
 * is in the environment.
 */
export function credential(
  itemTitle: string,
  field: "username" | "password",
): Pulumi.Output<string> {
  const found = OnePassword.getItemOutput({ vault, title: itemTitle });
  return Pulumi.secret(
    found[field].apply((value) => {
      if (!value) throw new Error(`1Password item "${itemTitle}" has no "${field}".`);
      return value;
    }),
  );
}

/** The lookup behind `setting`, apart from Pulumi so its error can be tested. */
export function findSetting(sections: OnePassword.GetItemResult["sections"], label: string) {
  const section = sections?.find((candidate) => candidate.label === "settings");
  const field = section?.fields?.find((candidate) => candidate.label === label);
  if (!field?.value) {
    throw new Error(`1Password item "${title}" has no "${label}" in its "settings" section.`);
  }
  return field.value;
}
