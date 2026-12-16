module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/src/**/*.test.[jt]s?(x)'],
  // React Native compiles lazily required components during the first render;
  // on a cold transform cache (every fresh CI runner) that alone can pass 5 s.
  testTimeout: 30000,
  moduleNameMapper: {
    '^@deepseek-ai/dsh-api-session-controller/client$': '<rootDir>/node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/client/index.js',
    '^@deepseek-ai/dsh-api-workspace-controller/client$': '<rootDir>/node_modules/@deepseek-ai/dsh-api-workspace-controller/lib/types/client/index.js',
    '^@deepseek-ai/dsh-client-file-upload/client$': '<rootDir>/node_modules/@deepseek-ai/dsh-client-file-upload/lib/types/client/index.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@deepseek-ai/.*|@standard-schema/.*|zod/.*|immer/.*|zustand/.*))',
  ],
};
