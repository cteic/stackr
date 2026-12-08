import shared from '@cteic/prettier-config';

// stackr keeps its own trailing-comma and arrow-paren style and skips import sorting,
// so adopting the shared preset reformats no files.
const { semi, singleQuote, printWidth, tabWidth } = shared;

/** @type {import("prettier").Config} */
const config = {
  semi,
  singleQuote,
  printWidth,
  tabWidth,
  trailingComma: 'all',
  arrowParens: 'avoid',
};

export default config;
