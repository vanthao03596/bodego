import { describe, expect, it } from 'vitest'

import { isShortLink, videoOf } from './video'

const id = 'dQw4w9WgXcQ'

describe('A pasted video', () => {
  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/watch?app=desktop&v=${id}&t=43s&list=PL1`,
    `  youtube.com/watch?v=${id} `,
    `https://youtu.be/${id}?si=abc`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/live/${id}?feature=share`,
    `<iframe width="560" height="315" src="https://www.youtube.com/embed/${id}?si=a&amp;start=3" title="x"></iframe>`,
    `Xem video này: https://youtu.be/${id}`,
    `https://www.youtube.com/watch?v=${id}" onload="alert(1)`,
  ])('on YouTube: %s', (text) => {
    expect(videoOf(text)).toMatchObject({
      url: `https://www.youtube.com/watch?v=${id}`,
      tall: false,
    })
  })

  it.each([
    [`https://youtube.com/shorts/${id}?feature=share`, `https://www.youtube.com/shorts/${id}`],
    [
      'https://www.tiktok.com/@shop.vn/video/7301234567890123456?is_from_webapp=1',
      'https://www.tiktok.com/@shop.vn/video/7301234567890123456',
    ],
    [
      '<blockquote class="tiktok-embed" cite="https://www.tiktok.com/@shop/video/7301234567890123456" data-video-id="7301234567890123456"><section></section></blockquote>',
      'https://www.tiktok.com/@shop/video/7301234567890123456',
    ],
    [
      'https://www.tiktok.com/embed/v2/7301234567890123456',
      'https://www.tiktok.com/@/video/7301234567890123456',
    ],
  ])('as high as a phone: %s', (text, url) => {
    expect(videoOf(text)).toMatchObject({ url, tall: true })
  })

  it.each([
    ['https://vimeo.com/76979871', 'https://vimeo.com/76979871', '76979871?autoplay'],
    ['vimeo.com/76979871/8272103f6e', 'https://vimeo.com/76979871/8272103f6e', '?h=8272103f6e&'],
    [
      'https://player.vimeo.com/video/76979871?h=8272103f6e&badge=0',
      'https://vimeo.com/76979871/8272103f6e',
      '?h=8272103f6e&',
    ],
    ['https://vimeo.com/channels/staffpicks/76979871', 'https://vimeo.com/76979871', '76979871?'],
  ])('on Vimeo: %s', (text, url, player) => {
    const video = videoOf(text)
    expect(video?.url).toBe(url)
    expect(video?.player).toContain(player)
  })

  it.each([
    '',
    'video của shop',
    'javascript:alert(1)',
    `https://youtube.com.shop.vn/watch?v=${id}`,
    'https://www.youtube.com/@bodego',
    'https://www.youtube.com/playlist?list=PL1',
    'https://www.facebook.com/watch?v=123',
    'https://shop.vn/video.mp4',
    'https://www.tiktok.com/@shop',
  ])('is none: %s', (text) => {
    expect(videoOf(text)).toBeUndefined()
  })

  it('from an address that it wrote itself is the same one', () => {
    for (const text of [`https://youtu.be/${id}`, 'vimeo.com/76979871/8272103f6e']) {
      const video = videoOf(text)
      expect(videoOf(video?.url ?? '')).toEqual(video)
    }
  })

  it('has to be opened first when it comes from the app of TikTok', () => {
    expect(isShortLink('https://vt.tiktok.com/ZSabc123/')).toBe(true)
    expect(isShortLink('https://www.tiktok.com/t/ZTabc/')).toBe(true)
    expect(isShortLink('https://www.tiktok.com/@shop/video/73')).toBe(false)
    expect(isShortLink('https://')).toBe(false)
  })
})
