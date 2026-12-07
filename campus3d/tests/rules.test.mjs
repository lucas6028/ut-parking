import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePlate, validatePlate, validatePhone, normalizePhone, formatPhone, maskPhone,
  rocDate, addWorkingDays, deadlineFor, demoEventDate, validateTimes, isoDate,
} from '../src/visitor/rules.js';

test('normalizePlate', () => {
  assert.equal(normalizePlate('ＡＢＣ－１２３４'), 'ABC-1234');
  assert.equal(normalizePlate(' abc 1234 '), 'ABC-1234');
  assert.equal(normalizePlate('abc1234'), 'ABC-1234');
  assert.equal(normalizePlate('1234ab'), '1234-AB');
  assert.equal(normalizePlate('ABC-1234'), 'ABC-1234');
  assert.equal(normalizePlate('abc—1234'), 'ABC-1234');
  assert.equal(normalizePlate('a1b2c3'), 'A1B2C3'); // several boundaries: no guess
});

test('validatePlate', () => {
  assert.equal(validatePlate('ABC-1234'), null);
  assert.equal(validatePlate('1234-AB'), null);
  assert.equal(validatePlate('AB-123'), null);
  assert.match(validatePlate(''), /請輸入車號/);
  assert.match(validatePlate('ABC1234'), /車號格式不正確/);
  assert.match(validatePlate('ABCD-12345'), /車號格式不正確/);
  assert.match(validatePlate('A-1234'), /車號格式不正確/);
  assert.match(validatePlate('ABC-DEF'), /車號格式不正確/);
  assert.match(validatePlate('123-4567'), /車號格式不正確/);
  assert.match(validatePlate('AB-12'), /車號格式不正確/);
});

test('phone', () => {
  assert.equal(validatePhone('0912-345-678'), null);
  assert.equal(validatePhone('0912345678'), null);
  assert.match(validatePhone('0812345678'), /10 碼/);
  assert.match(validatePhone('091234'), /10 碼/);
  assert.equal(normalizePhone('0912 345 678'), '0912345678');
  assert.equal(formatPhone('0912345678'), '0912-345-678');
  assert.equal(maskPhone('0912345678'), '0912-***-678');
});

test('rocDate', () => {
  assert.equal(rocDate(new Date(2026, 9, 16)), '115 年 10 月 16 日（五）');
});

test('working days and deadline', () => {
  assert.equal(isoDate(deadlineFor(new Date(2026, 9, 26))), '2026-10-22');
  assert.equal(isoDate(deadlineFor(new Date(2026, 9, 28))), '2026-10-26');
  assert.equal(isoDate(addWorkingDays(new Date(2026, 9, 23), 1)), '2026-10-26');
});

test('demoEventDate', () => {
  assert.equal(isoDate(demoEventDate(new Date(2026, 9, 16))), '2026-10-26'); // Fri+10 = Mon
  assert.equal(isoDate(demoEventDate(new Date(2026, 9, 17))), '2026-10-27'); // Sat+10 = Tue
  assert.equal(isoDate(demoEventDate(new Date(2026, 9, 20))), '2026-10-30'); // Tue+10 = Fri
  assert.equal(isoDate(demoEventDate(new Date(2026, 9, 14))), '2026-10-26'); // Wed+10 = Sat -> Mon
  assert.equal(isoDate(demoEventDate(new Date(2026, 9, 15))), '2026-10-26'); // Thu+10 = Sun -> Mon
});

test('validateTimes', () => {
  assert.equal(validateTimes('08:30', '17:30'), null);
  assert.match(validateTimes('17:30', '08:30'), /晚於/);
  assert.match(validateTimes('08:30', '08:30'), /晚於/);
  assert.match(validateTimes('', '08:30'), /進入時間/);
  assert.match(validateTimes('08:30', ''), /離開時間/);
});
