const path = require('node:path');

module.exports = {
  rootDir: __dirname,
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: [path.join(__dirname, 'setupTests.js')],
  transform: {
    '^.+\\.jsx?$': ['babel-jest', { configFile: path.join(__dirname, 'babel.config.cjs') }],
  },
  moduleNameMapper: {
    '\\.(css|less|scss|sass)$': '<rootDir>/__mocks__/styleMock.cjs',
    '\\.(png|jpe?g|gif|webp|svg)$': '<rootDir>/__mocks__/fileMock.cjs',
    '^react$': '<rootDir>/../frontend/node_modules/react',
    '^react/(.*)$': '<rootDir>/../frontend/node_modules/react/$1',
    '^react-dom$': '<rootDir>/../frontend/node_modules/react-dom',
    '^react-dom/(.*)$': '<rootDir>/../frontend/node_modules/react-dom/$1',
  },
  moduleDirectories: ['node_modules', path.join(__dirname, '../frontend/node_modules')],
  testMatch: ['<rootDir>/**/*.test.{js,jsx}'],
};
