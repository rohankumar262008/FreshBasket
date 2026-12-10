module.exports = {
  testEnvironment: '<rootDir>/tests/jest.env.js',
  testMatch: ['**/tests/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  testTimeout: 60000,
  verbose: true,
  forceExit: true,
  clearMocks: true
};
