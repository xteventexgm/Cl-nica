import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.(spec|test)\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
  },
  collectCoverageFrom: [
    'src/modules/erp/fefo.engine.ts',
    'src/modules/withdrawals/withdrawal-state.machine.ts',
    'src/modules/workflow/sod.policy.ts',
    'src/modules/ai/ai-rbac.policy.ts',
    'src/modules/iot/iot-rules.policy.ts',
  ],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  testTimeout: 30000,
};

export default config;
