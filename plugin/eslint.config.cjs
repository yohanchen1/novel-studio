'use strict';
const globals=require('globals');

module.exports=[
  {
    files:['**/*.js','**/*.cjs'],
    languageOptions:{ecmaVersion:2023,sourceType:'commonjs',globals:globals.node},
    rules:{
      'no-undef':'error',
      'no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrors:'none',ignoreRestSiblings:true}],
      'no-redeclare':'error',
      'no-dupe-keys':'error',
      'no-dupe-class-members':'error',
      'no-dupe-args':'error',
      'no-unreachable':'error',
      'no-async-promise-executor':'error',
      'no-unsafe-finally':'error',
      'no-constant-binary-expression':'error',
      'no-fallthrough':'error',
    },
  },
  {
    files:['plugin/src/**/*.js','bench/agent/**/*.cjs','bench/film/**/*.js','bench/film/**/*.cjs','site/**/*.js'],
    languageOptions:{globals:globals.browser},
  },
];
