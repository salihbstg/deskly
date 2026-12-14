import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Ticket listeleme, arama ve okuma yetkileri (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const http = () => request(context.app.getHttpServer());

  const setup = async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    return { ...a, employee, staff: await seed.bearer(employee, a.id) };
  };
  /** Trigger'lar gereği durum ve geçmiş aynı transaction'da değişir. */
  const move = (
    companyId: string,
    ticketId: string,
    employeeId: string,
    from: string,
    to: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED',
  ) =>
    context.db.transaction(async (m) => {
      const columns = {
        IN_PROGRESS: '',
        RESOLVED: `, resolved_at=now(), auto_close_at=now() + interval '1 day'`,
        CLOSED: ', closed_at=now(), auto_close_at=NULL',
      }[to];
      await m.query(`UPDATE tickets SET status=$2${columns} WHERE id=$1`, [
        ticketId,
        to,
      ]);
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,$3,$4,'USER',$5)`,
        [companyId, ticketId, from, to, employeeId],
      );
    });
  const list = async (auth: Record<string, string>, query: object = {}) =>
    (await http().get('/tickets').query(query).set(auth).expect(200)).body;
  const ids = (body: { data: { id: string }[] }) => body.data.map((t) => t.id);

  it('yalnızca kendi şirketinin ticketlarını createdAt DESC döndürür', async () => {
    const a = await setup();
    const b = await setup();
    const first = await seed.ticket(a.id, a.employee);
    const second = await seed.ticket(a.id, null);
    const foreign = await seed.ticket(b.id, b.employee);

    const body = await list(a.staff, { companyId: b.id });
    expect(ids(body)).toEqual([second.id, first.id]);
    expect(body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 2,
      totalPages: 1,
    });
    expect(body.data[0]).toMatchObject({
      status: 'OPEN',
      requesterEmail: second.email,
      assignee: null,
      category: { name: second.email },
    });
    expect(body.data[1].assignee).toEqual({ id: a.employee, fullName: 'U' });
    await http().get(`/tickets/${foreign.id}`).set(a.staff).expect(404);
  });

  it('status, categoryId ve assigneeId filtreleri birlikte çalışır', async () => {
    const a = await setup();
    const b = await setup();
    const other = await seed.user(a.id);
    const mine = await seed.ticket(a.id, a.employee);
    const theirs = await seed.ticket(a.id, other);
    const free = await seed.ticket(a.id, null);
    const closed = await seed.ticket(a.id, a.employee);
    await move(a.id, closed.id, a.employee, 'OPEN', 'CLOSED');
    await seed.ticket(b.id, b.employee);

    expect(ids(await list(a.staff, { status: 'CLOSED' }))).toEqual([closed.id]);
    expect(ids(await list(a.staff, { assigneeId: other }))).toEqual([
      theirs.id,
    ]);
    expect(ids(await list(a.staff, { assigneeId: 'none' }))).toEqual([free.id]);
    expect(
      ids(await list(a.staff, { assigneeId: a.employee, status: 'OPEN' })),
    ).toEqual([mine.id]);
    // Başka şirketin çalışanı veya kategorisi sonuç vermez.
    expect(ids(await list(a.staff, { assigneeId: b.employee }))).toEqual([]);
    const [category] = await seed.sql(
      'SELECT category_id id FROM tickets WHERE id=$1',
      [mine.id],
    );
    expect(ids(await list(a.staff, { categoryId: category.id }))).toEqual([
      mine.id,
    ]);
    expect(ids(await list(b.staff, { categoryId: category.id }))).toEqual([]);
  });

  it('sayfalar ve geçersiz parametreleri reddeder', async () => {
    const a = await setup();
    const created = [];
    for (let i = 0; i < 3; i++) created.push(await seed.ticket(a.id, null));
    const second = await list(a.staff, { page: 2, limit: 2 });
    expect(ids(second)).toEqual([created[0].id]);
    expect(second.meta).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect((await list(a.staff, { page: 9 })).data).toEqual([]);
    for (const query of [
      { limit: 101 },
      { page: 0 },
      { status: 'BOZUK' },
      { categoryId: 'x' },
      { assigneeId: '' },
    ]) {
      await http().get('/tickets').query(query).set(a.staff).expect(400);
    }
    await http().get('/tickets/bozuk').set(a.staff).expect(400);
  });

  it('detay mesaj ve geçmişleri sırayla verir; hassas alan içermez', async () => {
    const a = await setup();
    const t = await seed.ticket(a.id, null);
    const customer = await http()
      .post('/customers')
      .set(a.auth)
      .send({ email: t.email, fullName: 'Can' })
      .expect(201);
    await seed.sql(
      `UPDATE customers SET external_id='gizli-dis-kimlik' WHERE id=$1`,
      [customer.body.id],
    );
    await seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
      t.id,
      customer.body.id,
    ]);
    await seed.sql(
      `INSERT INTO ticket_messages(company_id,ticket_id,sender_type,sender_user_id,body)
       VALUES ($1,$2,'EMPLOYEE',$3,'yanıt')`,
      [a.id, t.id, a.employee],
    );
    await seed.sql(
      `INSERT INTO ticket_assignment_history(company_id,ticket_id,new_assignee_id,method,reason)
       VALUES ($1,$2,$3,'AUTO','NEW_TICKET')`,
      [a.id, t.id, a.employee],
    );
    await seed.sql(
      `INSERT INTO ticket_assignment_history(company_id,ticket_id,previous_assignee_id,method,reason)
       VALUES ($1,$2,$3,'AUTO','ASSIGNEE_DEACTIVATED')`,
      [a.id, t.id, a.employee],
    );
    await seed.sql('UPDATE tickets SET assignee_id=$2 WHERE id=$1', [
      t.id,
      a.employee,
    ]);
    await move(a.id, t.id, a.employee, 'OPEN', 'IN_PROGRESS');
    await move(a.id, t.id, a.employee, 'IN_PROGRESS', 'RESOLVED');

    const res = await http().get(`/tickets/${t.id}`).set(a.staff).expect(200);
    const person = { id: a.employee, fullName: 'U' };
    expect(res.body).toMatchObject({
      status: 'RESOLVED',
      requester: {
        email: t.email,
        customerId: customer.body.id,
        fullName: 'Can',
      },
      assignee: person,
      messages: [
        { senderType: 'CUSTOMER', senderEmail: t.email, sender: null },
        { senderType: 'EMPLOYEE', sender: person, body: 'yanıt' },
      ],
      assignmentHistory: [
        { reason: 'NEW_TICKET', previousAssignee: null, newAssignee: person },
        { reason: 'ASSIGNEE_DEACTIVATED', newAssignee: null },
      ],
      statusHistory: [
        { previousStatus: null, newStatus: 'OPEN', changedByEmail: t.email },
        { newStatus: 'IN_PROGRESS', changedBy: person },
        { newStatus: 'RESOLVED', changedBy: person },
      ],
    });
    for (const key of ['createdAt', 'updatedAt', 'resolvedAt', 'autoCloseAt']) {
      expect(res.body[key]).toEqual(expect.any(String));
    }
    expect(JSON.stringify(res.body)).not.toMatch(
      /password|token|hash|externalId|gizli-dis-kimlik|lastAssignedAt|companyId|"role"/i,
    );

    const closed = await seed.ticket(a.id, null);
    await move(a.id, closed.id, a.employee, 'OPEN', 'CLOSED');
    await http().get(`/tickets/${closed.id}`).set(a.staff).expect(200);
  });

  it('Customer, Guest, pasif ve kimliksiz erişemez', async () => {
    const a = await setup();
    const t = await seed.ticket(a.id, null);
    const [customer] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name)
       VALUES ($1,'k@x.com','K') RETURNING id`,
      [a.id],
    );
    const guest = await seed.sign({
      sub: t.id,
      ticketId: t.id,
      companyId: a.id,
      type: 'guest',
    });
    const forbidden = [await seed.bearer(customer.id, a.id, 'customer'), guest];
    for (const path of ['/tickets', `/tickets/${t.id}`]) {
      for (const auth of forbidden) {
        await http().get(path).set(auth).expect(403);
      }
      await http().get(path).expect(401);
    }
    await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
      a.employee,
    ]);
    await http().get('/tickets').set(a.staff).expect(401);
    await http().get(`/tickets/${t.id}`).set(a.staff).expect(401);
  });

  const createCustomer = async (companyId: string, email: string) => {
    const [{ id }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at)
       VALUES ($1,$2,'C',now()) RETURNING id`,
      [companyId, email],
    );
    return {
      id: id as string,
      auth: await seed.bearer(id as string, companyId, 'customer'),
    };
  };
  const link = (ticketId: string, customerId: string) =>
    seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
      ticketId,
      customerId,
    ]);
  const guestAuth = (companyId: string, ticketId: string) =>
    seed.sign({ sub: ticketId, ticketId, companyId, type: 'guest' });
  const subject = (ticketId: string, value: string) =>
    seed.sql('UPDATE tickets SET subject=$2 WHERE id=$1', [ticketId, value]);
  const category = async (ticketId: string) =>
    (
      await seed.sql('SELECT category_id id FROM tickets WHERE id=$1', [
        ticketId,
      ])
    )[0].id as string;
  const found = async (auth: Record<string, string>, query: object) =>
    ids(await list(auth, query));

  it('Founder liste, detay, atama geçmişi ve mesajları okur', async () => {
    const a = await setup();
    const b = await setup();
    const t = await seed.ticket(a.id, a.employee);
    const foreign = await seed.ticket(b.id, b.employee);
    await seed.sql(
      `INSERT INTO ticket_assignment_history(company_id,ticket_id,new_assignee_id,method,reason)
       VALUES ($1,$2,$3,'AUTO','NEW_TICKET')`,
      [a.id, t.id, a.employee],
    );

    expect(await found(a.auth, {})).toEqual([t.id]);
    const detail = await http().get(`/tickets/${t.id}`).set(a.auth).expect(200);
    expect(detail.body.assignmentHistory).toMatchObject([
      { reason: 'NEW_TICKET', newAssignee: { id: a.employee } },
    ]);
    const messages = await http()
      .get(`/tickets/${t.id}/messages`)
      .set(a.auth)
      .expect(200);
    expect(messages.body.meta.total).toBe(1);

    for (const path of [
      `/tickets/${foreign.id}`,
      `/tickets/${foreign.id}/messages`,
    ]) {
      await http().get(path).set(a.auth).expect(404);
    }
    expect(await found(a.auth, { ticketId: foreign.id })).toEqual([]);
  });

  it('Founder mesaj gönderemez, atayamaz, durum değiştiremez ve kapatamaz', async () => {
    const a = await setup();
    const other = await seed.user(a.id);
    const t = await seed.ticket(a.id, a.employee);
    const snapshot = () =>
      seed.sql(
        `SELECT t.status, t.assignee_id, t.updated_at,
                (SELECT count(*)::int FROM ticket_messages WHERE ticket_id=t.id) messages,
                (SELECT count(*)::int FROM email_notifications WHERE ticket_id=t.id) mails
         FROM tickets t WHERE t.id=$1`,
        [t.id],
      );
    const before = await snapshot();

    await http()
      .post(`/tickets/${t.id}/messages`)
      .set(a.auth)
      .send({ content: 'x' })
      .expect(403);
    await http()
      .patch(`/tickets/${t.id}/assignment`)
      .set(a.auth)
      .send({ employeeId: other })
      .expect(403);
    for (const status of ['IN_PROGRESS', 'RESOLVED', 'CLOSED']) {
      await http()
        .patch(`/tickets/${t.id}/status`)
        .set(a.auth)
        .send({ status })
        .expect(403);
    }

    expect(await snapshot()).toEqual(before);
  });

  it('customerId yalnızca o müşterinin ticketlarını, şirket sınırında döndürür', async () => {
    const a = await setup();
    const b = await setup();
    const old = await seed.ticket(a.id, a.employee);
    await move(a.id, old.id, a.employee, 'OPEN', 'CLOSED');
    const current = await seed.ticket(a.id, null);
    const other = await seed.ticket(a.id, a.employee);
    const customer = await createCustomer(a.id, old.email);
    const neighbour = await createCustomer(a.id, other.email);
    await link(old.id, customer.id);
    await link(current.id, customer.id);
    await link(other.id, neighbour.id);
    // Adres değişse de eski talepler müşteride kalır.
    await seed.sql('UPDATE customers SET email=$2 WHERE id=$1', [
      customer.id,
      'yeni@ornek.com',
    ]);

    for (const auth of [a.staff, a.auth]) {
      const body = await list(auth, { customerId: customer.id });
      expect(ids(body)).toEqual([current.id, old.id]);
      expect(body.meta.total).toBe(2);
    }
    expect(
      ids(await list(a.staff, { customerId: customer.id, status: 'CLOSED' })),
    ).toEqual([old.id]);
    expect(
      ids(await list(a.staff, { customerId: customer.id, limit: 1, page: 2 })),
    ).toEqual([old.id]);
    // Başka şirketin kullanıcısı aynı kimlikle hiçbir şey göremez.
    expect(await list(b.staff, { customerId: customer.id })).toMatchObject({
      data: [],
      meta: { total: 0 },
    });
    await http()
      .get('/tickets')
      .query({ customerId: 'x' })
      .set(a.staff)
      .expect(400);
  });

  it('e-posta araması eski ticket adresini ve güncel müşteri adresini bulur', async () => {
    const a = await setup();
    const b = await setup();
    const t = await seed.ticket(a.id, a.employee);
    await seed.ticket(a.id, a.employee);
    const customer = await createCustomer(a.id, t.email);
    await link(t.id, customer.id);
    await seed.sql('UPDATE customers SET email=$2 WHERE id=$1', [
      customer.id,
      'yeni.adres_x@ornek.com',
    ]);
    // Başka şirkette aynı adres karışmaz.
    const foreign = await seed.ticket(b.id, b.employee);
    const stranger = await createCustomer(b.id, 'yeni.adres_x@ornek.com');
    await link(foreign.id, stranger.id);

    for (const email of [
      t.email,
      t.email.toUpperCase(),
      '  Yeni.Adres_X@ORNEK.com ',
      'adres_x@',
    ]) {
      expect(await found(a.staff, { email })).toEqual([t.id]);
      expect(await found(a.auth, { email })).toEqual([t.id]);
    }
    // Joker karakterler düz metindir.
    for (const email of ['%', 'adres%ornek', 'yeni_adres', '\\']) {
      expect(await found(a.staff, { email })).toEqual([]);
    }
    expect(await found(a.staff, { email: '_' })).toEqual([t.id]);
  });

  it('konu araması kısmi ve büyük/küçük harf duyarsızdır; jokerler düz metindir', async () => {
    const a = await setup();
    const b = await setup();
    const percent = await seed.ticket(a.id, null);
    const underscore = await seed.ticket(a.id, null);
    const slash = await seed.ticket(a.id, null);
    await subject(percent.id, 'Fatura %50 indirim');
    await subject(underscore.id, 'Fatura kod_1');
    await subject(slash.id, 'Yol C:\\temp');
    const foreign = await seed.ticket(b.id, null);
    await subject(foreign.id, 'Fatura %50 indirim');

    expect(await found(a.staff, { subject: 'FATURA' })).toEqual([
      underscore.id,
      percent.id,
    ]);
    expect(await found(a.staff, { subject: '%' })).toEqual([percent.id]);
    expect(await found(a.staff, { subject: '_' })).toEqual([underscore.id]);
    expect(await found(a.staff, { subject: '\\' })).toEqual([slash.id]);
    expect(await found(a.staff, { subject: 'yok' })).toEqual([]);
  });

  it('konu araması Türkçe I/ı ve İ/i çiftlerini ayrı tutar', async () => {
    const a = await setup();
    const titled = async (value: string) => {
      const t = await seed.ticket(a.id, null);
      await subject(t.id, value);
      return t.id;
    };
    const light = await titled('IŞIK');
    const refund = await titled('İADE');
    const wet = await titled('ISLAK');
    const lower = await titled('ılık iğne');
    const solution = await titled('ÇÖZÜM ÖĞÜN ŞÜPHE');

    for (const [term, expected] of [
      ['ışık', [light]],
      ['Işık', [light]],
      ['iade', [refund]],
      ['İade', [refund]],
      ['ıslak', [wet]],
      ['ILIK', [lower]],
      ['İĞNE', [lower]],
      // I ile i, İ ile ı eşit değildir.
      ['işik', []],
      ['ıade', []],
      ['Iade', []],
      ['islak', []],
      ['İSLAK', []],
      ['ilik', []],
      ['IĞNE', []],
      // Diğer harfler etkilenmez.
      ['çözüm', [solution]],
      ['öğün şüphe', [solution]],
    ] as const) {
      expect([term, await found(a.staff, { subject: term })]).toEqual([
        term,
        expected,
      ]);
    }
  });

  it('e-posta araması dil bağımsız kalır: büyük I küçük i ile eşleşir', async () => {
    const a = await setup();
    const t = await seed.ticket(a.id, null);
    const customer = await createCustomer(a.id, 'ilker.isik@x.com');
    await link(t.id, customer.id);

    expect(await found(a.staff, { email: 'ILKER.ISIK' })).toEqual([t.id]);
    expect(await found(a.staff, { email: 'ılker' })).toEqual([]);
  });

  it('filtrelerin tamamı birlikte uygulanır ve toplamı doğru sayar', async () => {
    const a = await setup();
    const b = await setup();
    const createdAt = '2026-03-01T10:00:00Z';
    const t = await seed.ticket(a.id, a.employee, { createdAt });
    await subject(t.id, 'Kargo gecikti');
    const other = await seed.ticket(a.id, null, { createdAt });
    await subject(other.id, 'Kargo gecikti');
    const query = {
      ticketId: t.id,
      email: t.email,
      subject: 'kargo',
      status: 'OPEN',
      categoryId: await category(t.id),
      assigneeId: a.employee,
      createdFrom: '2026-03-01T00:00:00Z',
      createdTo: '2026-03-02T00:00:00Z',
      limit: 1,
    };

    const body = await list(a.staff, query);
    expect(ids(body)).toEqual([t.id]);
    expect(body.meta).toEqual({ page: 1, limit: 1, total: 1, totalPages: 1 });
    expect(await found(a.staff, { ...query, assigneeId: 'none' })).toEqual([]);
    expect(await found(a.staff, { ...query, status: 'CLOSED' })).toEqual([]);
    expect(await found(b.staff, query)).toEqual([]);
    // Filtre şirket sınırını kaldıramaz.
    expect(await found(b.staff, { email: t.email })).toEqual([]);
    expect((await list(a.staff, { subject: 'kargo', limit: 1 })).meta).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
  });

  it('tarih aralığı from dahil, to hariçtir ve saat diliminden bağımsızdır', async () => {
    const a = await setup();
    const at = (createdAt: string) =>
      seed.ticket(a.id, null, { createdAt }).then((t) => t.id);
    const before = await at('2026-03-01T09:59:59.999Z');
    const start = await at('2026-03-01T10:00:00Z');
    const inside = await at('2026-03-01T11:00:00Z');
    const end = await at('2026-03-01T12:00:00Z');

    for (const [createdFrom, createdTo] of [
      ['2026-03-01T10:00:00Z', '2026-03-01T12:00:00Z'],
      ['2026-03-01T13:00:00+03:00', '2026-03-01T07:00:00-05:00'],
    ]) {
      expect(await found(a.staff, { createdFrom, createdTo })).toEqual([
        inside,
        start,
      ]);
    }
    expect(
      await found(a.staff, { createdFrom: '2026-03-01T12:00:00Z' }),
    ).toEqual([end]);
    expect(await found(a.staff, { createdTo: '2026-03-01T10:00:00Z' })).toEqual(
      [before],
    );
  });

  it('eşit createdAt id ile sıralanır; sayfalar tekrarsızdır ve CLOSED listededir', async () => {
    const a = await setup();
    const createdAt = '2026-03-01T10:00:00Z';
    const created: string[] = [];
    for (let i = 0; i < 5; i++) {
      created.push((await seed.ticket(a.id, null, { createdAt })).id);
    }
    await move(a.id, created[0], a.employee, 'OPEN', 'CLOSED');

    const pages: string[] = [];
    for (let page = 1; page <= 3; page++) {
      pages.push(...(await found(a.staff, { page, limit: 2 })));
    }
    expect(pages).toEqual([...created].sort());
  });

  it('geçersiz arama parametrelerini 400 ile reddeder', async () => {
    const a = await setup();
    for (const query of [
      { ticketId: 'x' },
      { email: '' },
      { subject: '   ' },
      { createdFrom: '2026-01-01' },
      { createdTo: '2026-01-01T10:00:00' },
      {
        createdFrom: '2026-01-02T00:00:00Z',
        createdTo: '2026-01-01T00:00:00Z',
      },
      {
        createdFrom: '2026-01-01T00:00:00Z',
        createdTo: '2026-01-01T00:00:00Z',
      },
    ]) {
      await http().get('/tickets').query(query).set(a.staff).expect(400);
    }
    for (const url of [
      // Kodlanmamış + boşluğa dönüşür.
      '/tickets?createdFrom=2026-01-01T00:00:00+03:00',
      '/tickets?email=a&email=b',
      '/tickets?subject=%00',
    ]) {
      await http().get(url).set(a.staff).expect(400);
    }
  });

  it('Customer yalnızca hesabına bağlı ticketları listeler', async () => {
    const a = await setup();
    const b = await setup();
    const at = (hour: number) => ({ createdAt: `2026-03-01T${hour}:00:00Z` });
    const closed = await seed.ticket(a.id, a.employee, at(10));
    await move(a.id, closed.id, a.employee, 'OPEN', 'CLOSED');
    const open = await seed.ticket(a.id, a.employee, at(11));
    const customer = await createCustomer(a.id, 'musteri@x.com');
    await link(closed.id, customer.id);
    await link(open.id, customer.id);

    // Aynı adresle açılmış ama hesaba bağlanmamış (misafir) ticket.
    const unlinked = await createCustomer(a.id, 'bos@x.com');
    const guestTicket = await seed.ticket(a.id, null);
    await seed.sql('UPDATE customers SET email=$2 WHERE id=$1', [
      unlinked.id,
      guestTicket.email,
    ]);
    const neighbour = await createCustomer(a.id, 'komsu@x.com');
    const theirs = await seed.ticket(a.id, null);
    await link(theirs.id, neighbour.id);
    const foreign = await seed.ticket(b.id, null);
    await link(foreign.id, (await createCustomer(b.id, 'musteri@x.com')).id);

    const mine = async (auth: Record<string, string>, query: object = {}) =>
      (await http().get('/my/tickets').query(query).set(auth).expect(200)).body;
    const body = await mine(customer.auth, {
      companyId: b.id,
      customerId: neighbour.id,
    });
    expect(ids(body)).toEqual([open.id, closed.id]);
    expect(body.meta).toEqual({ page: 1, limit: 10, total: 2, totalPages: 1 });
    expect(Object.keys(body.data[0]).sort()).toEqual([
      'categoryId',
      'createdAt',
      'id',
      'status',
      'subject',
    ]);
    expect(ids(await mine(customer.auth, { page: 2, limit: 1 }))).toEqual([
      closed.id,
    ]);
    expect((await mine(unlinked.auth)).data).toEqual([]);
    await http()
      .get('/my/tickets')
      .query({ limit: 101 })
      .set(customer.auth)
      .expect(400);

    // Engelli müşteri görüntülemeye devam eder.
    await http()
      .post('/blocked-emails')
      .set(a.auth)
      .send({ email: 'musteri@x.com', reason: 'deneme' })
      .expect(201);
    expect(ids(await mine(customer.auth))).toEqual([open.id, closed.id]);

    await seed.sql('UPDATE customers SET is_active=false WHERE id=$1', [
      customer.id,
    ]);
    await http().get('/my/tickets').set(customer.auth).expect(401);
  });

  it('Guest, personel ve kimliksiz müşteri listesine; Customer ve Guest personel okumalarına erişemez', async () => {
    const a = await setup();
    const t = await seed.ticket(a.id, a.employee);
    const customer = await createCustomer(a.id, t.email);
    await link(t.id, customer.id);
    const guest = await guestAuth(a.id, t.id);

    for (const auth of [guest, a.staff, a.auth]) {
      await http().get('/my/tickets').set(auth).expect(403);
    }
    await http().get('/my/tickets').expect(401);
    for (const auth of [customer.auth, guest]) {
      for (const path of ['/tickets', `/tickets/${t.id}/messages`]) {
        await http().get(path).set(auth).expect(403);
      }
    }
  });
});
