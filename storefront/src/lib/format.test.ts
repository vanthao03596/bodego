import { expect, test } from 'vitest'

import {
  emailProblem,
  formatMinutes,
  howLong,
  lettersOf,
  optionValue,
  percentOff,
  phoneProblem,
} from './format'

test('how much less something costs', () => {
  expect(percentOff(459_000, 549_000)).toBe(16)
  expect(percentOff(71_000, 100_000)).toBe(29)
})

test('how long a delivery takes', () => {
  expect(howLong({ minDays: 3, maxDays: 5 })).toBe('3–5 ngày')
})

test('how long there is to pay', () => {
  expect(formatMinutes(1440)).toBe('24 giờ')
  expect(formatMinutes(90)).toBe('1 giờ 30 phút')
  expect(formatMinutes(45)).toBe('45 phút')
})

test('phone numbers', () => {
  expect(phoneProblem('0901 234 567', 'VN')).toBeUndefined()
  expect(phoneProblem('+84 901.234.567', 'VN')).toBeUndefined()
  expect(phoneProblem('0901 23', 'VN')).toBe('Số điện thoại còn thiếu 4 số.')
  expect(phoneProblem('09012345678', 'VN')).toBe('Số điện thoại thừa 1 số.')
  expect(phoneProblem('024 3825 1234', 'VN')).toBeUndefined()
  expect(phoneProblem('024 3825 123', 'VN')).toBe('Số điện thoại còn thiếu 1 số.')
  expect(phoneProblem('0123456789', 'VN')).toBe('Không có đầu số này. Kiểm tra lại số điện thoại.')
  expect(phoneProblem('090a234567', 'VN')).toBe('Số điện thoại chỉ có chữ số.')
  expect(phoneProblem('8123 4567', 'SG')).toBeUndefined()
  expect(phoneProblem(' ', 'SG')).toBe('Nhập số điện thoại để shop gọi khi giao.')
})

test('email addresses', () => {
  expect(emailProblem(' ')).toBeUndefined()
  expect(emailProblem(' an.nguyen+shop@mail.example.vn ')).toBeUndefined()
  expect(emailProblem('an.gmail.com')).toBe('Email còn thiếu @. Sửa lại hoặc để trống.')
  for (const wrong of [
    'an@gmail',
    'an@gmail.',
    'an@@gmail.com',
    'an nguyen@gmail.com',
    '@gmail.com',
  ]) {
    expect(emailProblem(wrong)).toBe('Email này chưa đúng. Sửa lại hoặc để trống.')
  }
})

test('a value with its option', () => {
  expect(optionValue('Màu', 'Đỏ gạch')).toBe('màu Đỏ gạch')
})

test('room for the values of an option', () => {
  const room = (...labels: Array<string>) =>
    lettersOf(
      labels.map((label) => ({ label })),
      14,
    )
  expect(room('S', '2XL')).toEqual({ '--letters': 3 })
  expect(room('Tay ngắn', 'Tay dài có nút cài ở cổ tay')).toEqual({ '--letters': 14 })
  // Only between words can it go on in a second line.
  expect(room('Wasserabweisend grau')).toEqual({ '--letters': 15 })
})
