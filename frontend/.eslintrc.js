module.exports = {
  env: {
    es6: true,
    browser: true,
    jest: true,
  },
  extends: ["react-app"],
  parserOptions: {
    ecmaFeatures: { jsx: true },
    ecmaVersion: 2018,
    sourceType: "module",
  },
  rules: {
    "no-console": "off",
  },
};
