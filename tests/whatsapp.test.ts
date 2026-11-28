import { describe, expect, it } from 'vitest'
import { hmacSha256Hex } from '../src/lib/crypto'
import {
  buildCategoryMenuList,
  buildPaginatedZoneList,
  parseWhatsAppWebhookPayload,
  verifyMetaWebhookSignature,
  verifyWebhookChallengeToken,
  type ZoneItem,
} from '../src/server/providers/whatsapp'

describe('WhatsApp webhook verification & parsing', () => {
  it('verifies Meta X-Hub-Signature-256 fail-closed', async () => {
    const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
    const secret = 'meta_app_secret_123'
    const digest = await hmacSha256Hex(rawBody, secret)

    expect(await verifyMetaWebhookSignature(rawBody, `sha256=${digest}`, secret)).toBe(true)
    expect(await verifyMetaWebhookSignature(`${rawBody} `, `sha256=${digest}`, secret)).toBe(false)
    expect(await verifyMetaWebhookSignature(rawBody, digest, secret)).toBe(false)
    expect(await verifyMetaWebhookSignature(rawBody, null, secret)).toBe(false)
    expect(await verifyMetaWebhookSignature(rawBody, `sha256=${digest}`, '')).toBe(false)
  })

  it('verifies GET webhook verify token fail-closed', async () => {
    expect(await verifyWebhookChallengeToken('my_secret_token', 'my_secret_token')).toBe(true)
    expect(await verifyWebhookChallengeToken('wrong', 'my_secret_token')).toBe(false)
    expect(await verifyWebhookChallengeToken('', '')).toBe(false)
    expect(await verifyWebhookChallengeToken(null, 'my_secret_token')).toBe(false)
  })

  it('parses text, audio, image, and interactive messages with E.164 normalization', () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'pnid_1' },
                contacts: [{ wa_id: '237650123456', profile: { name: 'Paul' } }],
                messages: [
                  {
                    id: 'wamid.1',
                    from: '237650123456',
                    timestamp: '1700000001',
                    type: 'text',
                    text: { body: 'Je veux 2 poulets DG' },
                  },
                  {
                    id: 'wamid.2',
                    from: '237650123456',
                    timestamp: '1700000002',
                    type: 'audio',
                    audio: { id: 'media_99', mime_type: 'audio/ogg; codecs=opus' },
                  },
                  {
                    id: 'wamid.3',
                    from: '237650123456',
                    timestamp: '1700000003',
                    type: 'image',
                    image: { id: 'img_1', caption: 'Voici le recu' },
                  },
                  {
                    id: 'wamid.4',
                    from: '237650123456',
                    timestamp: '1700000004',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'btn_confirm', title: 'Confirmer' },
                    },
                  },
                  {
                    id: 'wamid.5',
                    from: '237650123456',
                    timestamp: '1700000005',
                    type: 'interactive',
                    interactive: {
                      type: 'list_reply',
                      list_reply: { id: 'zone_2', title: 'Akwa' },
                    },
                  },
                  {
                    id: 'wamid.6',
                    from: '237650123456',
                    timestamp: '1700000006',
                    type: 'interactive',
                    interactive: {
                      type: 'nfm_reply',
                      nfm_reply: {
                        response_json: '{"collection_mode":"delivery","selected_items":["1"]}',
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    }

    const parsed = parseWhatsAppWebhookPayload(payload)
    expect(parsed).toHaveLength(6)
    expect(parsed[0]).toMatchObject({
      phoneNumberId: 'pnid_1',
      from: '237650123456',
      pushName: 'Paul',
      type: 'text',
      text: 'Je veux 2 poulets DG',
    })
    expect(parsed[1].audio).toEqual({
      id: 'media_99',
      mimeType: 'audio/ogg; codecs=opus',
    })
    expect(parsed[2].text).toBe('Voici le recu')
    expect(parsed[3].buttonReply).toEqual({ id: 'btn_confirm', title: 'Confirmer' })
    expect(parsed[4].listReply?.id).toBe('zone_2')
    expect(parsed[5].flowData).toEqual({ collection_mode: 'delivery', selected_items: ['1'] })

    expect(parseWhatsAppWebhookPayload({ object: 'page', entry: [] })).toEqual([])
  })

  it('paginates delivery zones while never exceeding Meta 10 total rows per message', () => {
    const makeZones = (count: number): ZoneItem[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `z_${i + 1}`,
        zoneNumber: i + 1,
        quarter: i < 12 ? 'Akwa' : 'Bonapriso',
        name: `Secteur ${i + 1}`,
        price: 1000,
      }))

    const countRows = (sections: Array<{ rows: unknown[] }>) =>
      sections.reduce((acc, s) => acc + s.rows.length, 0)

    // <= 10 zones fits in 1 page with no navigation rows
    const small = buildPaginatedZoneList(makeZones(8), 0, 'fr')
    expect(small.totalPages).toBe(1)
    expect(countRows(small.sections)).toBe(8)

    // 25 zones must paginate cleanly with <= 10 rows on every page
    const zones25 = makeZones(25)
    const p0 = buildPaginatedZoneList(zones25, 0, 'fr')
    const p1 = buildPaginatedZoneList(zones25, 1, 'fr')
    const p2 = buildPaginatedZoneList(zones25, 2, 'fr')
    const p3 = buildPaginatedZoneList(zones25, 3, 'fr')

    expect(p0.totalPages).toBe(3)
    expect(countRows(p0.sections)).toBe(10) // 9 zones + next
    expect(countRows(p1.sections)).toBe(10) // 8 zones + prev + next
    expect(countRows(p2.sections)).toBe(9) // 8 remaining zones + prev
    expect(p3.page).toBe(2) // clamped to last page
  })

  it('parses native WhatsApp GPS location pins and builds compact category menu lists', () => {
    const locPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'pnid_1' },
                contacts: [{ wa_id: '237650123456', profile: { name: 'Paul' } }],
                messages: [
                  {
                    id: 'wamid.loc1',
                    from: '237650123456',
                    timestamp: '1700000010',
                    type: 'location',
                    location: {
                      latitude: 4.051056,
                      longitude: 9.767869,
                      name: 'Akwa Palace',
                      address: 'Boulevard de la Liberte, Douala',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    }

    const parsed = parseWhatsAppWebhookPayload(locPayload)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({
      type: 'location',
      location: {
        latitude: 4.051056,
        longitude: 9.767869,
        name: 'Akwa Palace',
        address: 'Boulevard de la Liberte, Douala',
      },
      text: 'Akwa Palace — Boulevard de la Liberte, Douala',
    })

    const categories = Array.from({ length: 12 }, (_, i) => ({
      id: `c${i + 1}`,
      name: `Categorie ${i + 1}`,
      nameEn: `Category ${i + 1}`,
    }))
    const products = categories.map((c) => ({ categoryId: c.id }))

    const menuList = buildCategoryMenuList({
      categories,
      products,
      merchantName: 'Friends Food',
      lang: 'fr',
      brandName: 'Yumika',
    })
    expect(menuList.buttonText).toBe('Voir le menu')
    expect(menuList.footer).toBe('powered by Yumika')
    expect(menuList.sections[0]?.rows).toHaveLength(10)
    expect(menuList.sections[0]?.rows[9]?.id).toBe('cat_all')
  })
})
