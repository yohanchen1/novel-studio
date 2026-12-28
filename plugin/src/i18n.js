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

function lineLabel(first,last=first) {
  const numbers=String(first)+(first===last?'':'–'+last);
  return isEnglish()?(first===last?'Line ':'Lines ')+numbers:'第 '+numbers+' 行';
}

module.exports = {setLanguage,isEnglish,tr,componentLabel,lineLabel};
