// Runs a Pulumi program against mocks and records what it registers, so unit
// tests need no cloud credentials, state or passphrase. Self-contained: another
// Pulumi project can import or copy this file as is.
import { readFileSync } from "node:fs";
import * as path from "node:path";
import * as pulumi from "@pulumi/pulumi";
import { parse } from "yaml";

export type Inputs = Record<string, any>;
export type StackConfig = Readonly<Record<string, string>>;

export interface RegisteredResource {
  type: string;
  name: string;
  inputs: Inputs;
}

const resourceKey = (type: string, name: string) => `${type}::${name}`;

export interface MockStackOptions {
  /** The directory holding `Pulumi.yaml` and `Pulumi.<stack>.yaml`. */
  projectDir: string;
  /** The stack whose committed config the program runs with, such as `dev`. */
  stack: string;
  /**
   * Provider-computed values by resource type, such as an ARN. They are
   * merged over the resource's inputs. Other types echo their inputs.
   */
  state?: Record<
    string,
    (resource: RegisteredResource, config: StackConfig) => { id?: string; state?: Inputs }
  >;
  /** Provider function results by token. An unmocked call throws. */
  calls?: Record<string, (inputs: Inputs, config: StackConfig) => Inputs>;
}

export interface MockedStack<T> {
  /** The program's module, with its stack outputs as exports. */
  program: T;
  /** The project and stack config the program ran with, by full key. */
  config: StackConfig;
  /** Every registered `type::name`, sorted; duplicates appear twice. */
  keys(): string[];
  /** The inputs of one resource; throws if it was never registered. */
  resource(type: string, name: string): Inputs;
  /** Every registered resource of a type, in registration order. */
  resourcesOfType(type: string): RegisteredResource[];
}

/**
 * Loads the stack's committed config, installs the mocks, runs the program
 * through `load` and waits until it has registered every resource. Lookups
 * are then synchronous, so a missing resource fails at once instead of
 * waiting for the test timeout.
 */
export async function runMockedStack<T>(
  options: MockStackOptions,
  load: () => Promise<T>,
): Promise<MockedStack<T>> {
  const { project, config } = readStackConfig(options.projectDir, options.stack);
  const registered: RegisteredResource[] = [];

  await pulumi.runtime.setMocks(
    {
      newResource: ({ type, name, inputs }) => {
        const resource = { type, name, inputs };
        registered.push(resource);
        const computed = options.state?.[type]?.(resource, config) ?? {};
        return {
          id: computed.id ?? `${name}-id`,
          state: { ...inputs, ...computed.state },
        };
      },
      call: ({ token, inputs }) => {
        const call = options.calls?.[token];
        if (!call) throw new Error(`call ${token} has no mock`);
        return call(inputs, config);
      },
    },
    project,
    options.stack,
  );
  pulumi.runtime.setAllConfig(config);

  const program = await load();
  // Drains the queue of pending resource registrations. Nothing registers
  // after this, so the registry below is complete.
  await pulumi.runtime.disconnect();

  return {
    program,
    config,
    keys: () => registered.map((r) => resourceKey(r.type, r.name)).toSorted(),
    resource: (type, name) => {
      const matches = registered.filter((r) => r.type === type && r.name === name);
      if (matches.length === 0)
        throw new Error(`resource ${resourceKey(type, name)} was never registered`);
      if (matches.length > 1)
        throw new Error(`resource ${resourceKey(type, name)} was registered twice`);
      return matches[0].inputs;
    },
    resourcesOfType: (type) => registered.filter((r) => r.type === type),
  };
}

/** Resolves an output's value; mocks resolve every output, so this settles. */
export function outputValue<T>(output: pulumi.Output<T>): Promise<T> {
  return new Promise((resolve) => output.apply(resolve));
}

// Merges project config from Pulumi.yaml with the stack's own config, the way
// the Pulumi CLI does, and namespaces bare keys with the project name.
function readStackConfig(projectDir: string, stack: string) {
  const readYaml = (file: string) => parse(readFileSync(path.join(projectDir, file), "utf8")) ?? {};
  const projectFile = readYaml("Pulumi.yaml");
  const stackFile = readYaml(`Pulumi.${stack}.yaml`);
  const project: string = projectFile.name;

  const config: Record<string, string> = {};
  const entries = [
    ...Object.entries(projectFile.config ?? {}),
    ...Object.entries(stackFile.config ?? {}),
  ];
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.includes(":") ? rawKey : `${project}:${rawKey}`;
    if (rawValue === null || typeof rawValue !== "object") {
      config[key] = String(rawValue);
      continue;
    }
    // Project config may also be `{ value }`, or a `{ type, default }` declaration.
    const value = (rawValue as Inputs).value ?? (rawValue as Inputs).default;
    if ("secure" in rawValue || (value !== undefined && typeof value === "object")) {
      throw new Error(`config ${key} is secret or structured; mock it with a plain test value`);
    }
    if (value !== undefined) config[key] = String(value);
  }
  return { project, config };
}
