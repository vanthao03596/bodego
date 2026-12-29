import { describe, expect, it } from 'vitest'

import { findCity, loadUnits, parseAddress, suggestCities, suggestWards } from './vietnam'

const units = await loadUnits()

describe('the list of places', () => {
  it('is complete', () => {
    expect(Object.keys(units)).toHaveLength(34)
    expect(Object.values(units).flat()).toHaveLength(3321)
  })
})

describe('findCity', () => {
  it.each(['TP.HCM', 'TPHCM', 'Thành phố Hồ Chí Minh', 'ho chi minh', 'Sài Gòn'])(
    'knows %s',
    (text) => expect(findCity(units, text)).toBe('Hồ Chí Minh'),
  )
  it("doesn't rename a province that merged", () => {
    expect(findCity(units, 'Bình Dương')).toBeUndefined()
  })
})

describe('suggestions', () => {
  it('find a province by its former name', () => {
    expect(suggestCities(units, 'binh duong')).toEqual([
      { value: 'Hồ Chí Minh', detail: 'gồm Bình Dương, Bà Rịa - Vũng Tàu cũ' },
    ])
  })
  it('find wards without accents, in the chosen city only', () => {
    const [first] = suggestWards(units, 'TP.HCM', 'sai gon')
    expect(first).toMatchObject({ value: 'Phường Sài Gòn', city: 'Hồ Chí Minh' })
    expect(suggestWards(units, 'Hà Nội', 'sai gon')).toEqual([])
  })
  it('name the province while none is chosen', () => {
    expect(suggestWards(units, '', 'ba dinh')).toContainEqual({
      value: 'Phường Ba Đình, Hà Nội',
      ward: 'Phường Ba Đình',
      city: 'Hà Nội',
    })
  })
})

describe('parseAddress', () => {
  it('reads one line', () => {
    expect(
      parseAddress(units, 'Nguyễn Thị Lan, 0901 234 567, 12/3 Lê Lợi, P. Sài Gòn, TP.HCM'),
    ).toEqual({
      address: {
        last_name: 'Nguyễn Thị',
        first_name: 'Lan',
        phone: '0901234567',
        address1: '12/3 Lê Lợi',
        ward: 'Phường Sài Gòn',
        city: 'Hồ Chí Minh',
        country: 'VN',
      },
      missing: [],
    })
  })

  it('reads labels on lines of their own', () => {
    const { address, missing } = parseAddress(
      units,
      'Tên: Trần Minh Quân\nSĐT: +84 912.345.678\nĐịa chỉ: số 5 ngõ 10 Đội Cấn, phường Ba Đình, Hà Nội',
    )
    expect(address).toMatchObject({
      last_name: 'Trần Minh',
      first_name: 'Quân',
      phone: '+84912345678',
      address1: 'số 5 ngõ 10 Đội Cấn',
      ward: 'Phường Ba Đình',
      city: 'Hà Nội',
    })
    expect(missing).toEqual([])
  })

  it('reads one without commas, with the name last', () => {
    expect(
      parseAddress(units, '25 võ văn tần phường xuân hòa hcm 0901234567 Lan').address,
    ).toMatchObject({
      first_name: 'Lan',
      address1: '25 võ văn tần',
      ward: 'Phường Xuân Hòa',
      city: 'Hồ Chí Minh',
    })
  })

  it('keeps the district and the ward it does not know in the address', () => {
    const { address, missing } = parseAddress(
      units,
      'Nguyễn Thái Bình 0901234567\n8 Nguyễn Huệ, Phường 99, Quận Tân Bình, TP Hồ Chí Minh, Việt Nam',
    )
    expect(address).toMatchObject({
      last_name: 'Nguyễn Thái',
      first_name: 'Bình',
      address1: '8 Nguyễn Huệ, Phường 99, Quận Tân Bình',
      ward: '',
      city: 'Hồ Chí Minh',
    })
    expect(missing).toEqual(['ward'])
  })

  it('puts a former province where it is now', () => {
    expect(parseAddress(units, '1 Đại lộ Bình Dương, Bình Dương').address).toMatchObject({
      address1: '1 Đại lộ Bình Dương',
      city: 'Hồ Chí Minh',
    })
  })

  it.each([
    '12 Nguyễn Huệ',
    '12 Nguyễn Huệ, phường Sài Gòn',
    '12 Xa lộ Hà Nội',
    '12 Xa lộ Hà Nội, An Khánh',
  ])('takes no street or ward for a province in "%s"', (address1) => {
    const { address, missing } = parseAddress(units, `Lan 0901234567, ${address1}`)
    expect(address).toMatchObject({ address1, ward: '', city: '' })
    expect(missing).toEqual(['ward', 'city'])
  })

  it('knows a name from a province by its accents, and a province before a postcode', () => {
    expect(
      parseAddress(units, 'Huệ 0901234567, 12 Lê Lợi, phường Thuận Hóa, Thành phố Huế 530000')
        .address,
    ).toMatchObject({
      first_name: 'Huệ',
      address1: '12 Lê Lợi',
      ward: 'Phường Thuận Hóa',
      city: 'Huế',
    })
  })

  it('says what is missing', () => {
    expect(parseAddress(units, '12 Lê Lợi').missing).toEqual(['name', 'phone', 'ward', 'city'])
  })
})
