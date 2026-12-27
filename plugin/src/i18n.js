'use strict';
const english = require('./en.json');
let language = 'zh';

function setLanguage(value) {
  language = value === 'en' ? 'en' : 'zh';
}

function isEnglish() { return language === 'en'; }

function tr(key) {
  return language === 'en' && Object.hasOwn(english,key) ? english[key] : key;
}

// Persisted keys, note contents, file names and user-defined labels must stay intact.
function componentLabel(widget) {
  return widget?.builtin ? tr(widget.name) : widget?.name;
}

module.exports = {setLanguage,isEnglish,tr,componentLabel};
