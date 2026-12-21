import { expect, describe as feature, it as scenario } from 'vitest';

import { READ_TOOL, sampleReadRequest } from './agent-read-tool';
import { bdd } from './bdd';
import { TOOLS, WALLET_SUMMARY_TOOL_NAME } from './mcp/tools';

const { given, then } = bdd;

feature('the read tool described on the Agent page', () => {
  const real = given('the descriptor the endpoint really serves', () =>
    TOOLS.find((tool) => tool.name === WALLET_SUMMARY_TOOL_NAME)
  );

  scenario('it names the real tool', () => {
    then('the names match', () => {
      expect(real).toBeDefined();
      expect(READ_TOOL.name).toBe(WALLET_SUMMARY_TOOL_NAME);
    });
  });

  scenario('it lists exactly the real arguments and which are required', () => {
    const schema: { properties: Record<string, unknown>; required: string[] } = JSON.parse(
      JSON.stringify(real?.inputSchema ?? { properties: {}, required: [] })
    );
    then('chain, address and currency are the only arguments', () =>
      expect(READ_TOOL.arguments.map((argument) => argument.name).sort()).toEqual(
        Object.keys(schema.properties).sort()
      )
    );
    then('chain and address are required and currency is optional', () => {
      expect(
        READ_TOOL.arguments.filter((argument) => argument.required).map((argument) => argument.name)
      ).toEqual(schema.required);
      expect(READ_TOOL.arguments.find((argument) => argument.name === 'currency')?.required).toBe(
        false
      );
    });
  });

  scenario('the sample request takes one address and nothing secret', () => {
    const request: {
      method: string;
      params: { name: string; arguments: Record<string, string> };
    } = JSON.parse(sampleReadRequest());
    then('it is one tools/call for the read tool', () => {
      expect(request.method).toBe('tools/call');
      expect(request.params.name).toBe(WALLET_SUMMARY_TOOL_NAME);
    });
    then('its arguments are a chain, a placeholder address and a currency', () => {
      expect(Object.keys(request.params.arguments).sort()).toEqual([
        'address',
        'chain',
        'currency',
      ]);
      expect(request.params.arguments.address).toMatch(/^<.*>$/);
      expect(sampleReadRequest()).not.toMatch(/key|seed|mnemonic|signature/i);
    });
  });
});
