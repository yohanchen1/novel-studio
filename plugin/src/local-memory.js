'use strict';

// A book can carry its own memory records in Markdown frontmatter. The optional
// engine has a separate database and uses the same shape for the writing tools.
function readFacts(frontmatter, chapter, rel_path) {
  const records = frontmatter.novel_memory;
  if (!Array.isArray(records)) return [];
  const result = [];
  for (const row of records) {
    if (!row || typeof row !== 'object' || typeof row.text !== 'string' || !row.text.trim()) continue;
    const chapter_no = row.chapter ?? chapter;
    if (!Number.isSafeInteger(chapter_no) || chapter_no < 0) continue;
    const value = name => typeof row[name] === 'string' ? row[name].trim() : '';
    const kind = value('kind');
    const person = value('person');
    const subject = value('subject');
    if (!['event','state','relation','belief'].includes(kind)) continue;
    if (kind !== 'event' && (!person || !subject)) continue;
    result.push({kind, person, subject, text:value('text'), chapter_no, rel_path,
      evidence_quote:value('quote'), is_true:typeof row.truth === 'boolean' ? row.truth : null});
  }
  return result;
}

function snapshot(records, at) {
  const per = Object.create(null);
  const entities = [];
  const events = [];
  const people = new Set();
  function register(name) {
    if (!name || people.has(name)) return;
    people.add(name);
    entities.push({id:name, name, aliases:[], kind:'character'});
    per[name] = {states:[], relations:[], beliefs:[]};
  }
  const latest = new Map();
  for (const record of records) {
    const {kind, person, subject, text, chapter_no, rel_path, evidence_quote} = record;
    if (at != null && chapter_no > at) continue;
    register(person);
    const source = {chapter_no, rel_path, evidence_quote};
    if (kind === 'event') {
      events.push({...source, participants:person?[person]:[], summary:text});
      continue;
    }
    if (kind === 'relation') register(subject);
    const key = JSON.stringify([kind,person,subject]);
    if ((latest.get(key)?.chapter_no ?? -1) <= chapter_no) latest.set(key,record);
  }
  for (const {kind,person,subject,text,chapter_no,rel_path,evidence_quote,is_true} of latest.values()) {
    const source = {chapter_no,rel_path,evidence_quote};
    if (kind === 'state') per[person].states.push({...source, field:subject, value:text, since_chapter:chapter_no});
    if (kind === 'belief') per[person].beliefs.push({...source, subject, belief:text, learned_chapter:chapter_no, is_true});
    if (kind === 'relation') per[person].relations.push({...source, from_name:person, to_name:subject, rel_type:text});
  }
  events.sort((a,b)=>a.chapter_no-b.chapter_no);
  return {entities, per, events, at:at ?? null};
}

module.exports = { readFacts, snapshot };
