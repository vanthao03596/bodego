import type { Folder, MediaFile, MediaUse } from '../src/features/media/model'

type Draw = (color: string, shade: string, light: string) => string

const garments: Record<string, Draw> = {
  tee: (c, s, l) => `
    <path d="M145 95 205 70q45 34 90 0l60 25 60 75-52 40-28-26v226q-85 18-170 0V184l-28 26-52-40Z" fill="${c}"/>
    <path d="M205 70q45 34 90 0l-10-4q-35 24-70 0Z" fill="${l}"/><path d="M205 70q45 40 90 0" fill="none" stroke="${s}" stroke-width="7"/>
    <path d="M165 184q8 110 2 224M335 184q-8 110-2 224" fill="none" stroke="${s}" stroke-width="4" opacity=".6"/>
    <path d="M200 300q50 26 104-6M192 352q60 22 112 2" fill="none" stroke="${s}" stroke-width="4" opacity=".35"/>`,
  shirt: (c, s, l) => `
    <path d="M150 98 212 72l38 40 38-40 62 26 48 210-46 14-27-104v196q-75 16-150 0V218l-27 104-46-14Z" fill="${c}"/>
    <path d="m212 72 38 40-26 34-28-60ZM288 72l-38 40 26 34 28-60Z" fill="${l}" stroke="${s}" stroke-width="3"/>
    <path d="M250 112v310" stroke="${s}" stroke-width="4"/><path d="M280 190h40v44h-40z" fill="none" stroke="${s}" stroke-width="3"/>
    <g fill="${s}"><circle cx="258" cy="160" r="4"/><circle cx="258" cy="215" r="4"/><circle cx="258" cy="270" r="4"/><circle cx="258" cy="325" r="4"/><circle cx="258" cy="380" r="4"/></g>`,
  dress: (c, s, l) => `
    <path d="M205 60h18q27 34 54 0h18l14 96-14 54 72 212q-117 34-234 0l72-212-14-54Z" fill="${c}"/>
    <path d="M205 210q45 12 90 0" fill="none" stroke="${s}" stroke-width="8"/>
    <path d="M222 226 176 430M242 230l-14 208M262 230l16 208M280 226l46 202" fill="none" stroke="${s}" stroke-width="4" opacity=".5"/>
    <path d="M223 60q27 34 54 0" fill="none" stroke="${l}" stroke-width="5"/>`,
  trousers: (c, s, l) => `
    <path d="M178 60h144l22 372h-70L250 172l-24 260h-70Z" fill="${c}"/><path d="M178 60h144l2 26H176Z" fill="${l}"/>
    <path d="M250 86v86M192 96q-4 34-24 40M308 96q4 34 24 40M196 176l-8 246M304 176l8 246" fill="none" stroke="${s}" stroke-width="4" opacity=".65"/>`,
  jacket: (c, s, l) => `
    <path d="M148 100 208 74h84l60 26 46 216-48 12-25-100v186q-75 14-150 0V228l-25 100-48-12Z" fill="${c}"/>
    <path d="m208 74 42 62-30 40-34-86ZM292 74l-42 62 30 40 34-86Z" fill="${l}"/>
    <path d="M250 136v280M184 212h48v40h-48zM268 212h48v40h-48zM176 384q74 14 148 0" fill="none" stroke="${s}" stroke-width="4"/>
    <g fill="${l}"><circle cx="241" cy="200" r="5"/><circle cx="241" cy="260" r="5"/><circle cx="241" cy="320" r="5"/><circle cx="241" cy="376" r="5"/></g>`,
  bag: (c, s, l) => `
    <path d="M180 200v-50q0-70 70-70t70 70v50" fill="none" stroke="${s}" stroke-width="14"/>
    <path d="M130 196h240l20 222q-140 26-280 0Z" fill="${c}"/><path d="M130 196h240l3 32H127Z" fill="${l}"/>
    <path d="M215 300h70" stroke="${l}" stroke-width="8" stroke-linecap="round"/>`,
  cap: (c, s, l) => `
    <path d="M120 290q6-150 136-150 124 0 126 142Z" fill="${c}"/><path d="M120 290q132-44 262-8 74 14 72 42-108-34-232-6-84 18-102-28Z" fill="${s}"/>
    <path d="M256 140q-46 60-46 138M256 140q50 56 52 130" fill="none" stroke="${s}" stroke-width="4" opacity=".6"/><circle cx="256" cy="140" r="9" fill="${l}"/>`,
}

const swatches = {
  indigo: ['#3f5486', '#2c3c64', '#7387b5', '#e6eaf3'],
  white: ['#f6f3ec', '#cfc8b8', '#ffffff', '#dcd3c4'],
  black: ['#2f3136', '#17181b', '#5a5d64', '#e3e3e5'],
  olive: ['#7a8055', '#575c39', '#a5ab7e', '#edeee2'],
  clay: ['#b8694c', '#8d4b33', '#d99a81', '#f5e8e1'],
  sand: ['#d5b98f', '#aa8c60', '#eddcc0', '#f6f0e6'],
  rose: ['#cf8d96', '#a4646e', '#e8bcc2', '#f8ecee'],
  denim: ['#5f86a8', '#3f617f', '#94b3cd', '#e8eff5'],
} as const
type Color = keyof typeof swatches

const uri = (width: number, height: number, content: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`,
  )}`

/** The garment in the middle of a picture of any shape. */
function photo(kind: string, color: Color, width: number, height: number, zoom = 1) {
  const [main, shade, light, back] = swatches[color]
  const scale = (Math.min(width, height) / 500) * zoom
  return uri(
    width,
    height,
    `<defs><radialGradient id="g" cx=".5" cy=".35" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="${back}"/><rect width="100%" height="100%" fill="url(#g)"/>
    <ellipse cx="${width / 2}" cy="${height / 2 + 205 * scale}" rx="${170 * scale}" ry="${14 * scale}" fill="#000" opacity=".1"/>
    <g transform="translate(${width / 2 - 250 * scale} ${height / 2 - 245 * scale}) scale(${scale})">${garments[kind](main, shade, light)}</g>`,
  )
}

const text = (x: number, y: number, size: number, fill: string, words: string, weight = 700) =>
  `<text x="${x}" y="${y}" font-family="Georgia, serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${words}</text>`

function banner(
  color: Color,
  kinds: Array<string>,
  title: string,
  line: string,
  w = 1800,
  h = 600,
) {
  const [main, shade, light, back] = swatches[color]
  const tall = h > w
  const scale = tall ? w / 520 : h / 560
  return uri(
    w,
    h,
    `<rect width="100%" height="100%" fill="${back}"/><circle cx="${tall ? w / 2 : w * 0.76}" cy="${tall ? h * 0.66 : h / 2}" r="${Math.min(w, h) * 0.46}" fill="${light}" opacity=".55"/>
    ${kinds
      .map((kind, index) => {
        const x = tall ? w / 2 - 250 * scale : w * (0.54 + index * 0.2) - 60
        const y = tall ? h * 0.66 - 250 * scale : h / 2 - 250 * scale
        return `<g transform="translate(${x} ${y}) scale(${scale})">${garments[kind](index ? light : main, shade, light)}</g>`
      })
      .join('')}
    ${text(w * 0.07, tall ? h * 0.16 : h * 0.46, tall ? w * 0.11 : h * 0.15, shade, title)}
    ${text(w * 0.07, tall ? h * 0.22 : h * 0.62, tall ? w * 0.05 : h * 0.07, shade, line, 400)}`,
  )
}

const chart = uri(
  1200,
  900,
  `<rect width="100%" height="100%" fill="#fff"/>${text(80, 120, 56, '#2f3136', 'Bảng size áo')}
  ${['Size', 'Ngực', 'Dài', 'Cân nặng']
    .map((head, column) => text(80 + column * 270, 230, 36, '#6b6f76', head))
    .join('')}
  ${[
    ['S', '92 cm', '66 cm', '45-52 kg'],
    ['M', '98 cm', '69 cm', '53-62 kg'],
    ['L', '104 cm', '72 cm', '63-72 kg'],
    ['XL', '110 cm', '75 cm', '73-82 kg'],
  ]
    .map(
      (row, index) =>
        `<path d="M80 ${262 + index * 130}h1040" stroke="#dfe1e5" stroke-width="2"/>${row
          .map((cell, column) =>
            text(80 + column * 270, 342 + index * 130, 40, '#2f3136', cell, column ? 400 : 700),
          )
          .join('')}`,
    )
    .join('')}`,
)

const logo = uri(
  800,
  320,
  `<rect width="100%" height="100%" fill="#fff"/><circle cx="160" cy="160" r="86" fill="#3f5486"/><path d="M118 196V124h44q30 0 30 21 0 13-14 17 18 4 18 20 0 14-30 14Z" fill="#fff"/>${text(290, 190, 92, '#2c3c64', 'Bodego')}`,
)

function weave(color: Color) {
  const [main, shade, light] = swatches[color]
  return uri(
    1200,
    1200,
    `<defs><pattern id="w" width="48" height="48" patternUnits="userSpaceOnUse"><rect width="48" height="48" fill="${main}"/><path d="M0 12h48M0 36h48" stroke="${light}" stroke-width="7" opacity=".5"/><path d="M12 0v48M36 0v48" stroke="${shade}" stroke-width="7" opacity=".45"/></pattern></defs><rect width="100%" height="100%" fill="url(#w)"/>`,
  )
}

export const sampleFolders: Array<Folder> = [
  { id: 1, parentId: null, name: 'Sản phẩm' },
  { id: 2, parentId: 1, name: 'Áo' },
  { id: 3, parentId: 1, name: 'Quần và váy' },
  { id: 4, parentId: 1, name: 'Phụ kiện' },
  { id: 5, parentId: null, name: 'Trang web' },
  { id: 6, parentId: 5, name: 'Banner' },
  { id: 7, parentId: null, name: 'Tết 2027' },
  { id: 8, parentId: null, name: 'Bảng size' },
]

const product = (label: string): Array<MediaUse> => [{ kind: 'product', label }]
const website = (label: string): Array<MediaUse> => [{ kind: 'website', label }]

type Row = [
  name: string,
  folderId: number | null,
  url: string,
  width: number,
  height: number,
  kilobytes: number,
  uses?: Array<MediaUse>,
]

const rows: Array<Row> = [
  [
    'Banner Tết ngang',
    7,
    banner('clay', ['dress', 'bag'], 'Tết sum vầy', 'Ưu đãi đến 30%'),
    1800,
    600,
    286,
  ],
  [
    'Banner Tết điện thoại',
    7,
    banner('clay', ['dress'], 'Tết sum vầy', 'Ưu đãi đến 30%', 900, 1350),
    900,
    1350,
    214,
  ],
  [
    'Áo thun cotton xanh chàm',
    2,
    photo('tee', 'indigo', 1200, 1200),
    1200,
    1200,
    168,
    product('Áo thun cotton cổ tròn'),
  ],
  [
    'Áo thun cotton trắng',
    2,
    photo('tee', 'white', 1200, 1200),
    1200,
    1200,
    142,
    product('Áo thun cotton cổ tròn'),
  ],
  [
    'Áo thun cotton đen',
    2,
    photo('tee', 'black', 1200, 1200),
    1200,
    1200,
    151,
    product('Áo thun cotton cổ tròn'),
  ],
  ['Áo thun cotton ô liu', 2, photo('tee', 'olive', 1200, 1200), 1200, 1200, 160],
  ['IMG_4471', null, photo('shirt', 'rose', 1500, 2000), 1500, 2000, 1240],
  ['IMG_4472', null, photo('shirt', 'rose', 1500, 2000, 1.25), 1500, 2000, 1310],
  ['IMG_4475', null, photo('jacket', 'sand', 2000, 1500), 2000, 1500, 1460],
  [
    'Áo sơ mi linen trắng',
    2,
    photo('shirt', 'white', 1200, 1600),
    1200,
    1600,
    231,
    product('Áo sơ mi linen tay dài'),
  ],
  [
    'Áo sơ mi linen xanh',
    2,
    photo('shirt', 'denim', 1200, 1600),
    1200,
    1600,
    244,
    product('Áo sơ mi linen tay dài'),
  ],
  [
    'Áo khoác denim',
    2,
    photo('jacket', 'denim', 1600, 1600),
    1600,
    1600,
    398,
    [...product('Áo khoác denim'), ...website('Bộ sưu tập Mùa đông')],
  ],
  [
    'Áo khoác denim, mặt sau',
    2,
    photo('jacket', 'indigo', 1600, 1600),
    1600,
    1600,
    377,
    product('Áo khoác denim'),
  ],
  [
    'Quần ống rộng be',
    3,
    photo('trousers', 'sand', 1200, 1600),
    1200,
    1600,
    226,
    product('Quần ống rộng'),
  ],
  [
    'Quần ống rộng đen',
    3,
    photo('trousers', 'black', 1200, 1600),
    1200,
    1600,
    219,
    product('Quần ống rộng'),
  ],
  [
    'Đầm linen đất nung',
    3,
    photo('dress', 'clay', 1200, 1600),
    1200,
    1600,
    238,
    product('Đầm linen'),
  ],
  ['Đầm linen hồng', 3, photo('dress', 'rose', 1200, 1600), 1200, 1600, 242, product('Đầm linen')],
  ['Váy midi ô liu', 3, photo('dress', 'olive', 1200, 1600), 1200, 1600, 233],
  [
    'Túi vải canvas',
    4,
    photo('bag', 'sand', 1200, 1200),
    1200,
    1200,
    156,
    product('Túi vải canvas'),
  ],
  [
    'Túi vải canvas đen',
    4,
    photo('bag', 'black', 1200, 1200),
    1200,
    1200,
    149,
    product('Túi vải canvas'),
  ],
  [
    'Mũ lưỡi trai xanh',
    4,
    photo('cap', 'indigo', 1600, 1200),
    1600,
    1200,
    187,
    product('Mũ lưỡi trai'),
  ],
  ['Mũ lưỡi trai be', 4, photo('cap', 'sand', 1600, 1200), 1600, 1200, 181],
  [
    'Bảng size áo',
    8,
    chart,
    1200,
    900,
    74,
    [
      ...product('Áo thun cotton cổ tròn'),
      ...product('Áo sơ mi linen tay dài'),
      ...product('Áo khoác denim'),
    ],
  ],
  ['Logo cửa hàng', 5, logo, 800, 320, 28, website('Logo trên trang web')],
  [
    'Banner mùa đông',
    6,
    banner('denim', ['jacket', 'trousers'], 'Mùa đông ấm', 'Áo khoác mới về'),
    1800,
    600,
    274,
    website('Banner trang chủ'),
  ],
  [
    'Banner linen',
    6,
    banner('olive', ['shirt', 'dress'], 'Linen mát lành', 'Cho ngày nhẹ nhàng'),
    1800,
    600,
    268,
  ],
  ['Chất vải linen', null, weave('sand'), 1200, 1200, 612],
  ['Chất vải denim', null, weave('denim'), 1200, 1200, 655],
]

export const sampleFiles: Array<MediaFile> = rows.map(
  ([name, folderId, url, width, height, kilobytes, uses = []], index) => ({
    id: `sample-${index}`,
    name,
    url,
    folderId,
    width,
    height,
    size: kilobytes * 1000,
    type: name.startsWith('IMG') ? 'image/jpeg' : 'image/webp',
    createdAt: new Date(Date.UTC(2026, 11, 29, 9) - index * 17 * 3_600_000).toISOString(),
    createdBy: index % 3 === 1 ? 'Minh Anh' : 'Thảo',
    uses,
  }),
)
