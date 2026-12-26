const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const json = (schema: unknown, description = 'Успешный ответ') => ({
  description,
  content: { 'application/json': { schema } },
});

const dataResponse = (schemaName: string, description = 'Успешный ответ') =>
  json(
    {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: schemaRef(schemaName),
      },
    },
    description,
  );

const listResponse = (
  schemaName: string,
  withPagination = true,
  description = 'Список элементов',
) =>
  json(
    {
      type: 'object',
      required: withPagination ? ['success', 'data', 'meta'] : ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: { type: 'array', items: schemaRef(schemaName) },
        ...(withPagination ? { meta: schemaRef('Pagination') } : {}),
      },
    },
    description,
  );

const errorResponse = (description: string) => json(schemaRef('Error'), description);

const errorResponses = {
  400: errorResponse('Некорректный запрос или бизнес-правило'),
  401: errorResponse('Требуется действующий access-токен'),
  403: errorResponse('Недостаточно прав'),
  404: errorResponse('Объект не найден или недоступен'),
  409: errorResponse('Конфликт: дубликат, пересечение бронирований или ограничение связей'),
  422: errorResponse('Ошибка валидации входных данных'),
};

const bearer = [{ bearerAuth: [] }];

const paginationParameters = [
  { $ref: '#/components/parameters/Page' },
  { $ref: '#/components/parameters/Limit' },
];

const idParameter = { $ref: '#/components/parameters/Id' };
const userIdParameter = { $ref: '#/components/parameters/UserId' };
const resourceIdParameter = { $ref: '#/components/parameters/ResourceId' };
const fromParameter = { $ref: '#/components/parameters/From' };
const toParameter = { $ref: '#/components/parameters/To' };

const requestBody = (schemaName: string, required = true) => ({
  required,
  content: { 'application/json': { schema: schemaRef(schemaName) } },
});

const queryParameter = (name: string, schema: unknown, description?: string) => ({
  name,
  in: 'query',
  required: false,
  ...(description ? { description } : {}),
  schema,
});

const dateTimeString = { type: 'string', format: 'date-time' };
const nullableString = { type: 'string', nullable: true };

export const openApiDocument: Record<string, unknown> = {
  openapi: '3.0.3',
  info: {
    title: 'ResourceBooking API',
    version: '1.0.0',
    description: [
      'REST API для бронирования общих ресурсов организации: переговорных комнат, оборудования и сотрудников.',
      '',
      '**Авторизация.** Получите пару токенов через `POST /auth/login` или `POST /auth/register`, затем нажмите **Authorize** и укажите access-токен. Access-токен действует 15 минут по умолчанию; refresh-токен вращается при каждом обновлении и отзывается при выходе.',
      '',
      '**Время.** Все даты и время передаются в ISO 8601 с часовым поясом (например, `2026-05-20T10:00:00+10:00` или `2026-05-20T00:00:00.000Z`) и хранятся в PostgreSQL как `timestamptz`. Ответы содержат UTC-моменты в ISO 8601.',
      '',
      '**Ответы.** Успешные ответы имеют вид `{ "success": true, "data": ... }`, списки дополнительно содержат `meta.pagination`. Ошибки имеют вид `{ "success": false, "error": { "code", "message", "details?", "requestId?" } }`.',
    ].join('\n'),
  },
  servers: [{ url: '/api/v1', description: 'Версионированный REST API' }],
  tags: [
    { name: 'Auth', description: 'Регистрация, вход, обновление и отзыв токенов' },
    { name: 'Users', description: 'Профиль, справочник сотрудников и управление пользователями' },
    { name: 'Categories', description: 'Категории ресурсов' },
    { name: 'Resources', description: 'Общие ресурсы, их доступность и ответственные' },
    { name: 'Bookings', description: 'Бронирования, их изменение, отмена и участники' },
    { name: 'Calendar', description: 'Календарь, расписание и свободные интервалы' },
    { name: 'Notifications', description: 'Уведомления пользователя' },
  ],
  security: bearer,
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'JWT access-токен, полученный через /auth/login, /auth/register или /auth/refresh',
      },
    },
    parameters: {
      Page: {
        name: 'page',
        in: 'query',
        schema: { type: 'integer', minimum: 1, default: 1 },
        description: 'Номер страницы, начиная с 1',
      },
      Limit: {
        name: 'limit',
        in: 'query',
        schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        description: 'Количество элементов на странице',
      },
      Id: {
        name: 'id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
        description: 'Идентификатор объекта',
      },
      UserId: {
        name: 'userId',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
        description: 'Идентификатор пользователя',
      },
      ResourceId: {
        name: 'resourceId',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
        description: 'Идентификатор ресурса',
      },
      From: {
        name: 'from',
        in: 'query',
        required: true,
        schema: dateTimeString,
        description: 'Начало периода (включительно), ISO 8601 с часовым поясом',
      },
      To: {
        name: 'to',
        in: 'query',
        required: true,
        schema: dateTimeString,
        description:
          'Конец периода (не включительно), ISO 8601 с часовым поясом. Диапазон — не более 366 дней',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['success', 'error'],
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: {
                type: 'string',
                example: 'BOOKING_CONFLICT',
                description: 'Машиночитаемый код ошибки',
              },
              message: { type: 'string', example: 'Ресурс уже забронирован на выбранное время.' },
              details: {
                description: 'Безопасные детали: например, список ошибок валидации',
                oneOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }],
              },
              requestId: { type: 'string', nullable: true },
            },
          },
        },
      },
      Pagination: {
        type: 'object',
        required: ['pagination'],
        properties: {
          pagination: {
            type: 'object',
            required: ['page', 'limit', 'total', 'totalPages', 'hasNextPage', 'hasPreviousPage'],
            properties: {
              page: { type: 'integer', example: 1 },
              limit: { type: 'integer', example: 20 },
              total: { type: 'integer', example: 42 },
              totalPages: { type: 'integer', example: 3 },
              hasNextPage: { type: 'boolean', example: true },
              hasPreviousPage: { type: 'boolean', example: false },
            },
          },
        },
      },
      UserSummary: {
        type: 'object',
        required: ['id', 'firstName', 'lastName', 'email'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          email: { type: 'string', format: 'email' },
          position: nullableString,
        },
      },
      UserDirectoryEntry: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          middleName: nullableString,
          position: nullableString,
          department: nullableString,
        },
      },
      User: {
        type: 'object',
        required: ['id', 'email', 'firstName', 'lastName', 'role', 'isActive'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string', format: 'email' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          middleName: nullableString,
          position: nullableString,
          department: nullableString,
          phone: nullableString,
          role: { type: 'string', enum: ['USER', 'ADMIN', 'RESOURCE_MANAGER'] },
          isActive: { type: 'boolean' },
          createdAt: dateTimeString,
          updatedAt: dateTimeString,
          deletedAt: { ...dateTimeString, nullable: true },
        },
      },
      AuthTokens: {
        type: 'object',
        properties: {
          tokenType: { type: 'string', enum: ['Bearer'] },
          accessToken: { type: 'string' },
          refreshToken: { type: 'string' },
          accessTokenExpiresIn: {
            type: 'integer',
            example: 900,
            description: 'Время жизни access-токена в секундах',
          },
        },
      },
      AuthResponse: {
        type: 'object',
        required: ['user', 'tokens'],
        properties: {
          user: schemaRef('User'),
          tokens: schemaRef('AuthTokens'),
        },
      },
      Category: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Переговорные комнаты' },
          description: nullableString,
          createdAt: dateTimeString,
          updatedAt: dateTimeString,
          resourcesCount: { type: 'integer', example: 4 },
        },
      },
      ResourceManager: {
        allOf: [
          schemaRef('UserSummary'),
          {
            type: 'object',
            properties: { assignedAt: dateTimeString },
          },
        ],
      },
      Resource: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Переговорная «Север»' },
          description: { type: 'string' },
          categoryId: { type: 'string', format: 'uuid' },
          category: {
            type: 'object',
            properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } },
          },
          location: nullableString,
          capacity: { type: 'integer', nullable: true, example: 8 },
          attributes: {
            type: 'object',
            additionalProperties: true,
            example: { projector: true, videoConferencing: true, floor: 3 },
            description: 'Произвольные характеристики ресурса (JSON-объект)',
          },
          isActive: { type: 'boolean', description: 'Доступен ли ресурс для новых бронирований' },
          createdById: { type: 'string', format: 'uuid', nullable: true },
          createdAt: dateTimeString,
          updatedAt: dateTimeString,
          deletedAt: { ...dateTimeString, nullable: true },
          isArchived: { type: 'boolean' },
          managers: {
            type: 'array',
            items: schemaRef('ResourceManager'),
            description: 'Ответственные сотрудники с ролью RESOURCE_MANAGER',
          },
        },
      },
      BookingParticipant: {
        allOf: [
          schemaRef('UserSummary'),
          {
            type: 'object',
            properties: { addedAt: dateTimeString },
          },
        ],
      },
      BookingCalendarLinks: {
        type: 'object',
        required: ['icsUrl', 'googleUrl', 'outlookUrl'],
        properties: {
          icsUrl: {
            type: 'string',
            format: 'uri',
            description:
              'Ссылка на скачивание файла события .ics (требуется заголовок Authorization)',
          },
          googleUrl: {
            type: 'string',
            format: 'uri',
            description: 'Ссылка «Добавить в Google Календарь»',
          },
          outlookUrl: {
            type: 'string',
            format: 'uri',
            description: 'Ссылка «Добавить в Outlook»',
          },
        },
      },
      Booking: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          resourceId: { type: 'string', format: 'uuid' },
          resource: {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              name: { type: 'string' },
              categoryId: { type: 'string', format: 'uuid' },
              category: {
                type: 'object',
                properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } },
              },
              location: nullableString,
              isActive: { type: 'boolean' },
              isArchived: { type: 'boolean' },
            },
          },
          organizerId: { type: 'string', format: 'uuid' },
          organizer: schemaRef('UserSummary'),
          purpose: { type: 'string', example: 'Планирование спринта' },
          startAt: dateTimeString,
          endAt: dateTimeString,
          durationMinutes: { type: 'integer', example: 60 },
          status: { type: 'string', enum: ['ACTIVE', 'CANCELLED'] },
          participantIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
          participants: { type: 'array', items: schemaRef('BookingParticipant') },
          cancellationReason: nullableString,
          cancelledAt: { ...dateTimeString, nullable: true },
          cancelledById: { type: 'string', format: 'uuid', nullable: true },
          cancelledBy: { allOf: [schemaRef('UserSummary')], nullable: true },
          createdAt: dateTimeString,
          updatedAt: dateTimeString,
          calendar: schemaRef('BookingCalendarLinks'),
        },
      },
      Notification: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          bookingId: { type: 'string', format: 'uuid', nullable: true },
          type: {
            type: 'string',
            enum: [
              'BOOKING_CREATED',
              'BOOKING_UPDATED',
              'BOOKING_CANCELLED',
              'BOOKING_PARTICIPANT_ADDED',
              'BOOKING_PARTICIPANT_REMOVED',
            ],
          },
          title: { type: 'string' },
          message: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
          isRead: { type: 'boolean' },
          readAt: { ...dateTimeString, nullable: true },
          createdAt: dateTimeString,
        },
      },
      UnreadCount: {
        type: 'object',
        properties: { unreadCount: { type: 'integer', example: 3 } },
      },
      UpdatedCount: {
        type: 'object',
        properties: { updatedCount: { type: 'integer', example: 3 } },
      },
      TimeInterval: {
        type: 'object',
        properties: { startAt: dateTimeString, endAt: dateTimeString },
      },
      CalendarItemBase: {
        type: 'object',
        required: [
          'resourceId',
          'resourceName',
          'categoryId',
          'categoryName',
          'startAt',
          'endAt',
          'status',
          'visibility',
        ],
        properties: {
          resourceId: { type: 'string', format: 'uuid' },
          resourceName: { type: 'string' },
          categoryId: { type: 'string', format: 'uuid' },
          categoryName: { type: 'string' },
          startAt: dateTimeString,
          endAt: dateTimeString,
          status: { type: 'string', enum: ['ACTIVE', 'CANCELLED'] },
          visibility: {
            type: 'string',
            enum: ['full', 'busy'],
            description:
              '`busy` — только факт занятости для чужих бронирований; `full` — полные данные для организатора, участника, ответственного за ресурс или администратора',
          },
          id: { type: 'string', format: 'uuid', description: 'Только для visibility=full' },
          purpose: { type: 'string', description: 'Только для visibility=full' },
          organizer: schemaRef('UserSummary'),
          participantsCount: { type: 'integer', description: 'Только для visibility=full' },
          isMine: {
            type: 'boolean',
            description: 'Является ли текущий пользователь организатором или участником',
          },
        },
      },
      CalendarResponse: {
        type: 'object',
        properties: {
          range: {
            type: 'object',
            properties: { from: dateTimeString, to: dateTimeString },
          },
          timezone: { type: 'string', example: 'UTC' },
          items: { type: 'array', items: schemaRef('CalendarItemBase') },
        },
      },
      ResourceScheduleResponse: {
        allOf: [
          schemaRef('CalendarResponse'),
          { type: 'object', properties: { resource: schemaRef('Resource') } },
        ],
      },
      AvailabilityResponse: {
        type: 'object',
        properties: {
          resource: {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              name: { type: 'string' },
              categoryId: { type: 'string', format: 'uuid' },
              isActive: { type: 'boolean' },
            },
          },
          range: {
            type: 'object',
            properties: { from: dateTimeString, to: dateTimeString },
          },
          bookableFrom: {
            ...dateTimeString,
            description:
              'Начало ближайшего времени, доступного для новой брони (не раньше текущего момента)',
          },
          generatedAt: dateTimeString,
          timezone: { type: 'string', example: 'UTC' },
          isAvailable: { type: 'boolean', description: 'Активен ли ресурс для бронирования' },
          busy: { type: 'array', items: schemaRef('TimeInterval') },
          free: {
            type: 'array',
            items: schemaRef('TimeInterval'),
            description:
              'Свободные интервалы в пределах [bookableFrom, to); пуст для неактивного ресурса',
          },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['email', 'password', 'firstName', 'lastName'],
        additionalProperties: false,
        properties: {
          email: { type: 'string', format: 'email' },
          password: {
            type: 'string',
            minLength: 8,
            maxLength: 72,
            description: 'Минимум 8 символов, хотя бы одна буква и одна цифра',
          },
          firstName: { type: 'string', maxLength: 100 },
          lastName: { type: 'string', maxLength: 100 },
          middleName: nullableString,
          position: nullableString,
          department: nullableString,
          phone: nullableString,
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        additionalProperties: false,
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      RefreshRequest: {
        type: 'object',
        required: ['refreshToken'],
        additionalProperties: false,
        properties: { refreshToken: { type: 'string' } },
      },
      UpdateMeRequest: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: {
          email: { type: 'string', format: 'email' },
          firstName: { type: 'string', maxLength: 100 },
          lastName: { type: 'string', maxLength: 100 },
          middleName: nullableString,
          position: nullableString,
          department: nullableString,
          phone: nullableString,
        },
      },
      ChangePasswordRequest: {
        type: 'object',
        required: ['currentPassword', 'newPassword'],
        additionalProperties: false,
        properties: {
          currentPassword: { type: 'string' },
          newPassword: { type: 'string', minLength: 8, maxLength: 72 },
        },
      },
      UpdateUserAdminRequest: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: {
          email: { type: 'string', format: 'email' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          middleName: nullableString,
          position: nullableString,
          department: nullableString,
          phone: nullableString,
          role: { type: 'string', enum: ['USER', 'ADMIN', 'RESOURCE_MANAGER'] },
          isActive: { type: 'boolean' },
        },
      },
      CategoryRequest: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 100 },
          description: nullableString,
        },
      },
      CreateCategoryRequest: {
        type: 'object',
        required: ['name'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 100 },
          description: nullableString,
        },
      },
      CreateResourceRequest: {
        type: 'object',
        required: ['name', 'description', 'categoryId'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 150 },
          description: { type: 'string', maxLength: 5000 },
          categoryId: { type: 'string', format: 'uuid' },
          location: nullableString,
          capacity: { type: 'integer', minimum: 1, nullable: true },
          attributes: { type: 'object', additionalProperties: true, default: {} },
          isActive: { type: 'boolean', default: true },
          managerIds: {
            type: 'array',
            items: { type: 'string', format: 'uuid' },
            description:
              'Только администратор может назначать ответственных; менеджер автоматически становится ответственным за созданный им ресурс',
          },
        },
      },
      UpdateResourceRequest: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 150 },
          description: { type: 'string', maxLength: 5000 },
          categoryId: { type: 'string', format: 'uuid' },
          location: nullableString,
          capacity: { type: 'integer', minimum: 1, nullable: true },
          attributes: { type: 'object', additionalProperties: true },
          isActive: { type: 'boolean' },
          managerIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
        },
      },
      SetManagersRequest: {
        type: 'object',
        required: ['managerIds'],
        additionalProperties: false,
        properties: {
          managerIds: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 50 },
        },
      },
      CreateBookingRequest: {
        type: 'object',
        required: ['resourceId', 'startAt', 'purpose'],
        additionalProperties: false,
        description: 'Укажите ровно одно из полей endAt или durationMinutes',
        properties: {
          resourceId: { type: 'string', format: 'uuid' },
          startAt: dateTimeString,
          endAt: {
            ...dateTimeString,
            description: 'Альтернатива durationMinutes; должно быть позже startAt',
          },
          durationMinutes: {
            type: 'integer',
            minimum: 15,
            maximum: 10080,
            description: 'Альтернатива endAt',
          },
          purpose: { type: 'string', minLength: 3, maxLength: 500 },
          participantIds: {
            type: 'array',
            items: { type: 'string', format: 'uuid' },
            maxItems: 100,
          },
        },
      },
      UpdateBookingRequest: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        description:
          'Нельзя одновременно передавать endAt и durationMinutes. При изменении только startAt сохраняется прежняя длительность.',
        properties: {
          resourceId: { type: 'string', format: 'uuid' },
          startAt: dateTimeString,
          endAt: dateTimeString,
          durationMinutes: { type: 'integer', minimum: 15, maximum: 10080 },
          purpose: { type: 'string', minLength: 3, maxLength: 500 },
          participantIds: {
            type: 'array',
            items: { type: 'string', format: 'uuid' },
            description: 'Полный новый список участников (организатор исключается автоматически)',
          },
        },
      },
      CancelBookingRequest: {
        type: 'object',
        additionalProperties: false,
        properties: { reason: { type: 'string', maxLength: 500 } },
      },
      AddParticipantRequest: {
        type: 'object',
        required: ['userId'],
        additionalProperties: false,
        properties: { userId: { type: 'string', format: 'uuid' } },
      },
    },
  },
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Регистрация пользователя',
        description:
          'Создаёт пользователя с ролью USER и активную сессию. Назначить роль через регистрацию нельзя.',
        security: [],
        requestBody: requestBody('RegisterRequest'),
        responses: {
          201: dataResponse('AuthResponse', 'Пользователь зарегистрирован, токены выданы'),
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Вход в систему',
        security: [],
        requestBody: requestBody('LoginRequest'),
        responses: {
          200: dataResponse('AuthResponse'),
          401: errorResponse('Неверный email или пароль'),
          422: errorResponses[422],
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Обновление пары токенов',
        description:
          'Refresh-токен одноразовый: при успешном обновлении предыдущий токен становится недействительным. Повторное использование уже ротированного токена отзывает сессию.',
        security: [],
        requestBody: requestBody('RefreshRequest'),
        responses: {
          200: dataResponse('AuthResponse'),
          401: errorResponse('Refresh-токен недействителен, истёк или уже использован'),
          422: errorResponses[422],
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Выход из текущей сессии',
        description:
          'Отзывает сессию по refresh-токену. Access-токен этой сессии перестаёт действовать сразу. Повторный вызов или недействительный токен не раскрывают ошибку — ответ 204.',
        security: [],
        requestBody: requestBody('RefreshRequest'),
        responses: {
          204: { description: 'Сессия отозвана' },
          422: errorResponses[422],
        },
      },
    },
    '/auth/logout-all': {
      post: {
        tags: ['Auth'],
        summary: 'Выход из всех сессий',
        description:
          'Отзывает все сессии пользователя, включая текущую. После вызова текущий access-токен становится недействительным.',
        responses: {
          204: { description: 'Все сессии отозваны' },
          401: errorResponses[401],
        },
      },
    },
    '/users/me': {
      get: {
        tags: ['Users'],
        summary: 'Текущий пользователь',
        responses: { 200: dataResponse('User'), 401: errorResponses[401] },
      },
      patch: {
        tags: ['Users'],
        summary: 'Редактирование собственного профиля',
        requestBody: requestBody('UpdateMeRequest'),
        responses: {
          200: dataResponse('User'),
          401: errorResponses[401],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
    },
    '/users/me/password': {
      patch: {
        tags: ['Users'],
        summary: 'Смена пароля',
        description:
          'После успешной смены все остальные сессии пользователя отзываются; текущая сессия сохраняется.',
        requestBody: requestBody('ChangePasswordRequest'),
        responses: {
          204: { description: 'Пароль изменён' },
          400: errorResponse('Текущий пароль указан неверно (INVALID_CURRENT_PASSWORD)'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
    },
    '/users/directory': {
      get: {
        tags: ['Users'],
        summary: 'Справочник активных сотрудников',
        description:
          'Доступен всем авторизованным пользователям для выбора участников бронирований. Email и телефон в справочник не входят.',
        parameters: [
          ...paginationParameters,
          queryParameter(
            'search',
            { type: 'string', maxLength: 100 },
            'Поиск по ФИО, должности или подразделению',
          ),
        ],
        responses: {
          200: listResponse('UserDirectoryEntry'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
    },
    '/users': {
      get: {
        tags: ['Users'],
        summary: 'Список пользователей (ADMIN)',
        parameters: [
          ...paginationParameters,
          queryParameter('role', { type: 'string', enum: ['USER', 'ADMIN', 'RESOURCE_MANAGER'] }),
          queryParameter('isActive', { type: 'boolean' }),
          queryParameter('includeDeleted', { type: 'boolean', default: false }),
          queryParameter('search', { type: 'string', maxLength: 100 }),
          queryParameter('sortBy', {
            type: 'string',
            enum: ['createdAt', 'lastName', 'email', 'role'],
            default: 'createdAt',
          }),
          queryParameter('sortOrder', { type: 'string', enum: ['asc', 'desc'], default: 'desc' }),
        ],
        responses: {
          200: listResponse('User'),
          401: errorResponses[401],
          403: errorResponses[403],
          422: errorResponses[422],
        },
      },
    },
    '/users/{id}': {
      get: {
        tags: ['Users'],
        summary: 'Пользователь по идентификатору (ADMIN)',
        parameters: [idParameter],
        responses: {
          200: dataResponse('User'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
        },
      },
      patch: {
        tags: ['Users'],
        summary: 'Изменение пользователя, роли или активности (ADMIN)',
        description:
          'Администратор не может деактивировать или понизить собственную учётную запись. В системе всегда остаётся хотя бы один активный администратор. При деактивации сессии отзываются, а назначения ответственным снимаются.',
        parameters: [idParameter],
        requestBody: requestBody('UpdateUserAdminRequest'),
        responses: {
          200: dataResponse('User'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
      delete: {
        tags: ['Users'],
        summary: 'Удаление пользователя (ADMIN)',
        description:
          'Мягкое удаление: пользователь деактивируется, сессии и назначения ответственным отзываются, история сохраняется. Удаление запрещено при наличии предстоящих бронирований, где пользователь является организатором или участником.',
        parameters: [idParameter],
        responses: {
          204: { description: 'Пользователь удалён (архивирован)' },
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
        },
      },
    },
    '/categories': {
      get: {
        tags: ['Categories'],
        summary: 'Список категорий',
        parameters: [
          ...paginationParameters,
          queryParameter('search', { type: 'string', maxLength: 100 }),
          queryParameter('sortBy', {
            type: 'string',
            enum: ['name', 'createdAt'],
            default: 'name',
          }),
          queryParameter('sortOrder', { type: 'string', enum: ['asc', 'desc'], default: 'asc' }),
        ],
        responses: {
          200: listResponse('Category'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
      post: {
        tags: ['Categories'],
        summary: 'Создание категории (ADMIN)',
        requestBody: requestBody('CreateCategoryRequest'),
        responses: {
          201: dataResponse('Category', 'Категория создана'),
          401: errorResponses[401],
          403: errorResponses[403],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
    },
    '/categories/{id}': {
      get: {
        tags: ['Categories'],
        summary: 'Категория по идентификатору',
        parameters: [idParameter],
        responses: {
          200: dataResponse('Category'),
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
      patch: {
        tags: ['Categories'],
        summary: 'Изменение категории (ADMIN)',
        parameters: [idParameter],
        requestBody: requestBody('CategoryRequest'),
        responses: {
          200: dataResponse('Category'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
      delete: {
        tags: ['Categories'],
        summary: 'Удаление категории (ADMIN)',
        description: 'Удаление запрещено, если в категории есть ресурсы (включая архивные).',
        parameters: [idParameter],
        responses: {
          204: { description: 'Категория удалена' },
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
        },
      },
    },
    '/resources': {
      get: {
        tags: ['Resources'],
        summary: 'Список ресурсов с фильтрацией',
        parameters: [
          ...paginationParameters,
          queryParameter('categoryId', { type: 'string', format: 'uuid' }),
          queryParameter('isActive', { type: 'boolean' }),
          queryParameter('search', { type: 'string', maxLength: 150 }),
          queryParameter('location', { type: 'string', maxLength: 200 }),
          queryParameter('capacityMin', { type: 'integer', minimum: 1 }),
          queryParameter('capacityMax', { type: 'integer', minimum: 1 }),
          queryParameter('managerId', { type: 'string', format: 'uuid' }),
          queryParameter('includeDeleted', {
            type: 'boolean',
            default: false,
            description: 'Только для ADMIN; для остальных ролей — 403',
          }),
          queryParameter('sortBy', {
            type: 'string',
            enum: ['name', 'createdAt', 'updatedAt', 'capacity'],
            default: 'name',
          }),
          queryParameter('sortOrder', { type: 'string', enum: ['asc', 'desc'], default: 'asc' }),
        ],
        responses: {
          200: listResponse('Resource'),
          401: errorResponses[401],
          403: errorResponses[403],
          422: errorResponses[422],
        },
      },
      post: {
        tags: ['Resources'],
        summary: 'Создание ресурса (ADMIN или RESOURCE_MANAGER)',
        description:
          'Администратор может сразу назначить ответственных через managerIds. Ответственный сотрудник создаёт ресурс с собой в качестве ответственного.',
        requestBody: requestBody('CreateResourceRequest'),
        responses: {
          201: dataResponse('Resource', 'Ресурс создан'),
          401: errorResponses[401],
          403: errorResponses[403],
          422: errorResponses[422],
        },
      },
    },
    '/resources/{id}': {
      get: {
        tags: ['Resources'],
        summary: 'Подробная информация о ресурсе',
        parameters: [idParameter],
        responses: {
          200: dataResponse('Resource'),
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
      patch: {
        tags: ['Resources'],
        summary: 'Редактирование ресурса',
        description:
          'Доступно администратору или назначенному ответственному. Менять managerIds может только администратор.',
        parameters: [idParameter],
        requestBody: requestBody('UpdateResourceRequest'),
        responses: {
          200: dataResponse('Resource'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          422: errorResponses[422],
        },
      },
      delete: {
        tags: ['Resources'],
        summary: 'Удаление ресурса',
        description:
          'Мягкое удаление (архивирование) администратором или ответственным. Запрещено при наличии активных или предстоящих бронирований. История бронирований сохраняется.',
        parameters: [idParameter],
        responses: {
          204: { description: 'Ресурс архивирован' },
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
        },
      },
    },
    '/resources/{id}/managers': {
      put: {
        tags: ['Resources'],
        summary: 'Назначение ответственных за ресурс (ADMIN)',
        description:
          'Полностью заменяет список ответственных. Допускаются только активные пользователи с ролью RESOURCE_MANAGER.',
        parameters: [idParameter],
        requestBody: requestBody('SetManagersRequest'),
        responses: {
          200: dataResponse('Resource'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          422: errorResponses[422],
        },
      },
    },
    '/bookings': {
      get: {
        tags: ['Bookings'],
        summary: 'Список доступных пользователю бронирований',
        description:
          'USER видит только бронирования, где он организатор или участник. RESOURCE_MANAGER дополнительно видит бронирования ресурсов, за которые он ответственный. ADMIN видит все бронирования. Возвращаются бронирования, пересекающиеся с интервалом [from, to).',
        parameters: [
          ...paginationParameters,
          queryParameter('resourceId', { type: 'string', format: 'uuid' }),
          queryParameter('categoryId', { type: 'string', format: 'uuid' }),
          queryParameter('organizerId', { type: 'string', format: 'uuid' }),
          queryParameter('participantId', { type: 'string', format: 'uuid' }),
          queryParameter('status', { type: 'string', enum: ['ACTIVE', 'CANCELLED'] }),
          queryParameter('from', dateTimeString),
          queryParameter('to', dateTimeString),
          queryParameter('sortBy', {
            type: 'string',
            enum: ['startAt', 'endAt', 'createdAt'],
            default: 'startAt',
          }),
          queryParameter('sortOrder', { type: 'string', enum: ['asc', 'desc'], default: 'desc' }),
        ],
        responses: {
          200: listResponse('Booking'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
      post: {
        tags: ['Bookings'],
        summary: 'Создание бронирования',
        description:
          'Проверяет доступность и пересечения, блокирует строку ресурса на время транзакции. Дополнительно отсутствие пересечений гарантируется EXCLUDE-ограничением PostgreSQL. При конфликте возвращается 409 с кодом BOOKING_CONFLICT.',
        requestBody: requestBody('CreateBookingRequest'),
        responses: {
          201: dataResponse('Booking', 'Бронирование создано'),
          401: errorResponses[401],
          404: errorResponses[404],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
    },
    '/bookings/upcoming': {
      get: {
        tags: ['Bookings'],
        summary: 'Предстоящие бронирования пользователя',
        description:
          'Активные бронирования, где пользователь — организатор или участник, с началом в будущем в пределах указанного количества дней. Сортировка по началу (по возрастанию).',
        parameters: [
          ...paginationParameters,
          queryParameter('days', { type: 'integer', minimum: 1, maximum: 365, default: 30 }),
        ],
        responses: {
          200: listResponse('Booking'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
    },
    '/bookings/history': {
      get: {
        tags: ['Bookings'],
        summary: 'История бронирований пользователя',
        description:
          'Отменённые бронирования и завершившиеся (endAt ≤ сейчас), где пользователь — организатор или участник. Сортировка по началу (по убыванию).',
        parameters: paginationParameters,
        responses: {
          200: listResponse('Booking'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
    },
    '/bookings/{id}': {
      get: {
        tags: ['Bookings'],
        summary: 'Бронирование по идентификатору',
        description:
          'Доступно организатору, участнику, администратору или ответственному за ресурс. Для остальных пользователей возвращается 404.',
        parameters: [idParameter],
        responses: {
          200: dataResponse('Booking'),
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
      patch: {
        tags: ['Bookings'],
        summary: 'Редактирование бронирования',
        description:
          'Доступно организатору, администратору или ответственному за текущий ресурс. Перенос на другой ресурс ответственным разрешён только если он также ответственен за новый ресурс. Текущее бронирование исключается из проверки пересечений. Уже начавшиеся и отменённые бронирования не редактируются.',
        parameters: [idParameter],
        requestBody: requestBody('UpdateBookingRequest'),
        responses: {
          200: dataResponse('Booking', 'Бронирование изменено'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
      delete: {
        tags: ['Bookings'],
        summary: 'Отмена бронирования',
        description:
          'Мягкая отмена: бронирование получает статус CANCELLED и остаётся в истории. Доступно организатору, администратору или ответственному за ресурс до начала бронирования. Повторная отмена возвращает 409. Тело запроса необязательно.',
        parameters: [idParameter],
        requestBody: requestBody('CancelBookingRequest', false),
        responses: {
          200: dataResponse('Booking', 'Бронирование отменено'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
    },
    '/bookings/{id}/calendar.ics': {
      get: {
        tags: ['Bookings'],
        summary: 'Файл события .ics для бронирования',
        description:
          'Возвращает файл iCalendar (RFC 5545) с событием бронирования. Доступен тем же пользователям, что и GET /bookings/{id}. Файл синхронизируется после создания и изменения бронирования и удаляется после отмены. Ссылки на скачивание и добавление события во внешний календарь также содержатся в поле calendar каждого бронирования.',
        parameters: [idParameter],
        responses: {
          200: {
            description: 'Файл календаря',
            content: {
              'text/calendar': {
                schema: { type: 'string' },
                example: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n...\r\nEND:VCALENDAR\r\n',
              },
            },
          },
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
    },
    '/bookings/{id}/participants': {
      get: {
        tags: ['Bookings'],
        summary: 'Участники бронирования',
        parameters: [idParameter],
        responses: {
          200: listResponse('BookingParticipant', false, 'Участники бронирования'),
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
      post: {
        tags: ['Bookings'],
        summary: 'Добавление участника',
        description:
          'Организатор, администратор или ответственный за ресурс добавляет активного пользователя. Организатор не может быть добавлен как участник повторно. Добавленный пользователь получает уведомление.',
        parameters: [idParameter],
        requestBody: requestBody('AddParticipantRequest'),
        responses: {
          201: dataResponse('Booking', 'Участник добавлен; возвращено обновлённое бронирование'),
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
          422: errorResponses[422],
        },
      },
    },
    '/bookings/{id}/participants/{userId}': {
      delete: {
        tags: ['Bookings'],
        summary: 'Исключение участника',
        parameters: [idParameter, userIdParameter],
        responses: {
          204: { description: 'Участник исключён' },
          401: errorResponses[401],
          403: errorResponses[403],
          404: errorResponses[404],
          409: errorResponses[409],
        },
      },
    },
    '/calendar': {
      get: {
        tags: ['Calendar'],
        summary: 'Календарь бронирований за период',
        description:
          'Возвращает бронирования, пересекающиеся с [from, to), с учётом видимости. Чужие бронирования представлены только как busy-интервалы без цели, участников и идентификатора. По умолчанию возвращаются только активные бронирования.',
        parameters: [
          fromParameter,
          toParameter,
          queryParameter('resourceId', { type: 'string', format: 'uuid' }),
          queryParameter('categoryId', { type: 'string', format: 'uuid' }),
          queryParameter('status', {
            type: 'string',
            enum: ['ACTIVE', 'CANCELLED', 'ALL'],
            default: 'ACTIVE',
          }),
        ],
        responses: {
          200: dataResponse('CalendarResponse'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
    },
    '/calendar/resources/{resourceId}/schedule': {
      get: {
        tags: ['Calendar'],
        summary: 'Расписание конкретного ресурса',
        parameters: [resourceIdParameter, fromParameter, toParameter],
        responses: {
          200: dataResponse('ResourceScheduleResponse'),
          401: errorResponses[401],
          404: errorResponses[404],
          422: errorResponses[422],
        },
      },
    },
    '/calendar/resources/{resourceId}/availability': {
      get: {
        tags: ['Calendar'],
        summary: 'Занятость и свободные интервалы ресурса',
        description:
          'Возвращает занятые интервалы и свободные промежутки. Свободные интервалы начинаются не раньше текущего момента; для неактивного ресурса список free пуст. Для несуществующего или архивного ресурса возвращается 404.',
        parameters: [resourceIdParameter, fromParameter, toParameter],
        responses: {
          200: dataResponse('AvailabilityResponse'),
          401: errorResponses[401],
          404: errorResponses[404],
          422: errorResponses[422],
        },
      },
    },
    '/notifications': {
      get: {
        tags: ['Notifications'],
        summary: 'Уведомления текущего пользователя',
        parameters: [
          ...paginationParameters,
          queryParameter('unreadOnly', { type: 'boolean', default: false }),
          queryParameter('type', {
            type: 'string',
            enum: [
              'BOOKING_CREATED',
              'BOOKING_UPDATED',
              'BOOKING_CANCELLED',
              'BOOKING_PARTICIPANT_ADDED',
              'BOOKING_PARTICIPANT_REMOVED',
            ],
          }),
          queryParameter('sortOrder', { type: 'string', enum: ['asc', 'desc'], default: 'desc' }),
        ],
        responses: {
          200: listResponse('Notification'),
          401: errorResponses[401],
          422: errorResponses[422],
        },
      },
    },
    '/notifications/unread-count': {
      get: {
        tags: ['Notifications'],
        summary: 'Количество непрочитанных уведомлений',
        responses: {
          200: dataResponse('UnreadCount'),
          401: errorResponses[401],
        },
      },
    },
    '/notifications/read-all': {
      patch: {
        tags: ['Notifications'],
        summary: 'Отметить все уведомления прочитанными',
        responses: {
          200: dataResponse('UpdatedCount'),
          401: errorResponses[401],
        },
      },
    },
    '/notifications/{id}/read': {
      patch: {
        tags: ['Notifications'],
        summary: 'Отметить уведомление прочитанным',
        description:
          'Идемпотентно: повторное отметку уже прочитанного уведомления возвращает его без ошибки. Чужое уведомление недоступно (404).',
        parameters: [idParameter],
        responses: {
          200: dataResponse('Notification'),
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
    },
  },
};
