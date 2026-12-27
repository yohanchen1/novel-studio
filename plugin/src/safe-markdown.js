'use strict';
function displayMarkdown(value) {
  // Suppress executable fenced post-processors, raw HTML and automatic remote embeds.
  return value.replace(/(^|\n)([ \t>]*)(\x60{3,}|~{3,})[^\n]*/g,'$1$2$3')
    .replace(/!\[\[/g,'[[').replace(/!\[/g,'[').replace(/<(\/?[a-zA-Z][^>\n]*)>/g,'&lt;$1&gt;');
}

module.exports = { displayMarkdown };
