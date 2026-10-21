import test from 'node:test';
import assert from 'node:assert/strict';
import {analyticsEvent,analyticsDay} from '../src/keyword-analytics.mjs';
test('analytics accepts bounded keyword text and only canonical public Naver blog URLs',()=>{assert.deepEqual(analyticsEvent('search',' 커피 '),{kind:'search',value:'커피'});assert.deepEqual(analyticsEvent('blog','https://blog.naver.com/example_123'),{kind:'blog',value:'https://blog.naver.com/example_123'});for(const value of ['https://evil.example/blog','javascript:alert(1)','https://blog.naver.com/user?token=secret','https://blog.naver.com/user#secret'])assert.throws(()=>analyticsEvent('blog',value));assert.throws(()=>analyticsEvent('search','x'.repeat(101)));assert.throws(()=>analyticsEvent('password','secret'));});
test('analytics uses Korean calendar days',()=>{assert.equal(analyticsDay(Date.parse('2026-10-21T15:01:00Z')),'2026-10-22');});
