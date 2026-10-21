import test from 'node:test';
import assert from 'node:assert/strict';
import {filterAdvisorTopics} from '../src/keyword-web/advisor-topic-filter.js';
test('selected topic bundle retains only requested subjects, including empty/reset behavior',()=>{const rows=['스타·연예인','방송','드라마','스포츠','맛집'].map(topic=>({topic,rank:1}));assert.deepEqual(filterAdvisorTopics(rows,['스타·연예인','방송','드라마']).map(r=>r.topic),['스타·연예인','방송','드라마']);assert.equal(filterAdvisorTopics(rows,[]).length,5);assert.equal(filterAdvisorTopics(rows,['없는 주제']).length,0);});
