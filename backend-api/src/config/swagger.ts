export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Salón de Estudio Colaborativo - Backend API',
    version: '1.6.0',
    description:
      'API RESTful principal del Salón de Estudio Colaborativo en Tiempo Real (StudyRoom). Gestiona perfiles de usuario (US-04/US-05), creación, unión, edición y eliminación de salas de estudio con control de anfitrión (US-06/US-07/US-08), historial paginado de chat (US-11), configuración autenticada de servidores ICE STUN/TURN para videollamadas WebRTC (TS-03/US-12/US-13), lectura/escritura en Cloud Firestore y verificación de sesión con Firebase Authentication en 3 capas.',
  },
  servers: [
    {
      url: '/',
      description: 'Servidor actual (Local / Render)',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Firebase ID Token obtenido tras iniciar sesión en el cliente (Authorization: Bearer <token>).',
      },
    },
    schemas: {
      UserProfile: {
        type: 'object',
        properties: {
          uid: { type: 'string', example: 'f8a92b10c3d4e5' },
          firstName: { type: 'string', example: 'Santiago' },
          lastName: { type: 'string', example: 'Martínez' },
          username: {
            type: 'string',
            nullable: true,
            example: 'santi.martinez',
          },
          usernameLower: {
            type: 'string',
            nullable: true,
            example: 'santi.martinez',
          },
          email: { type: 'string', example: 'ejemplo@correo.com' },
          avatar: { type: 'string', example: 'SM' },
          provider: {
            type: 'string',
            enum: ['password', 'google'],
            example: 'password',
          },
          requiresUsername: { type: 'boolean', example: false },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      UpdateProfileRequest: {
        type: 'object',
        required: ['firstName', 'lastName', 'username', 'email'],
        properties: {
          firstName: {
            type: 'string',
            minLength: 2,
            maxLength: 60,
            example: 'Santiago',
            description: 'Nombres del estudiante (también acepta el alias `nombres`).',
          },
          lastName: {
            type: 'string',
            minLength: 2,
            maxLength: 60,
            example: 'Martínez',
            description: 'Apellidos del estudiante (también acepta el alias `apellidos`).',
          },
          username: {
            type: 'string',
            minLength: 3,
            maxLength: 20,
            pattern: '^[a-zA-Z0-9._-]{3,20}$',
            example: 'santi.martinez',
            description: 'Nombre de usuario único sin espacios (3 a 20 caracteres).',
          },
          email: {
            type: 'string',
            format: 'email',
            maxLength: 254,
            example: 'ejemplo@correo.com',
            description: 'Correo electrónico único del estudiante (también acepta el alias `correo`).',
          },
          avatar: {
            type: 'string',
            maxLength: 500,
            example: '🎓',
            description: 'Iniciales, emoji predefinido o URL válida https:// del avatar.',
          },
        },
      },
      PatchProfileRequest: {
        type: 'object',
        properties: {
          firstName: {
            type: 'string',
            minLength: 2,
            maxLength: 60,
            example: 'Santiago',
          },
          lastName: {
            type: 'string',
            minLength: 2,
            maxLength: 60,
            example: 'Martínez',
          },
          username: {
            type: 'string',
            minLength: 3,
            maxLength: 20,
            pattern: '^[a-zA-Z0-9._-]{3,20}$',
            example: 'santi.martinez',
          },
          email: {
            type: 'string',
            format: 'email',
            maxLength: 254,
            example: 'ejemplo@correo.com',
          },
          avatar: {
            type: 'string',
            maxLength: 500,
            example: '🚀',
          },
        },
      },
      Room: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'SR-4K8M2P' },
          name: { type: 'string', example: 'Cálculo Integral — Grupo 2' },
          hostId: { type: 'string', example: 'f8a92b10c3d4e5' },
          hostUsername: { type: 'string', example: 'santi.martinez' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          isActive: { type: 'boolean', example: true },
          participantIds: {
            type: 'array',
            items: { type: 'string' },
            example: ['f8a92b10c3d4e5'],
          },
          pinnedMessage: {
            type: 'object',
            nullable: true,
            properties: {
              id: { type: 'string', example: 'msg_9xK2mPq8LmN1' },
              content: { type: 'string', example: 'Ejercicio 4: Integral de x*cos(x^2) dx' },
              senderUsername: { type: 'string', nullable: true, example: 'sofia_m' },
              pinnedBy: { type: 'string', example: 'f8a92b10c3d4e5' },
              pinnedAt: { type: 'string', format: 'date-time' },
            },
          },
        },
      },
      RoomMember: {
        type: 'object',
        properties: {
          uid: { type: 'string', example: 'f8a92b10c3d4e5' },
          firstName: { type: 'string', example: 'Sofia' },
          lastName: { type: 'string', example: 'Morales' },
          fullName: { type: 'string', example: 'Sofia Morales' },
          username: { type: 'string', nullable: true, example: 'sofia_m' },
          avatar: { type: 'string', nullable: true, example: 'SM' },
          isHost: { type: 'boolean', example: true },
        },
      },
      CreateRoomDto: {
        type: 'object',
        required: ['name'],
        properties: {
          name: {
            type: 'string',
            minLength: 3,
            maxLength: 50,
            example: 'Cálculo Integral — Grupo 2',
            description:
              'Nombre descriptivo de la sala de estudio (entre 3 y 50 caracteres tras recortar espacios).',
          },
        },
      },
      UpdateRoomDto: {
        type: 'object',
        required: ['name'],
        properties: {
          name: {
            type: 'string',
            minLength: 3,
            maxLength: 50,
            example: 'Cálculo Integral — Repaso Parcial 2',
            description:
              'Nuevo nombre de la sala de estudio (entre 3 y 50 caracteres tras recortar espacios).',
          },
        },
      },
      Message: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'msg_9xK2mPq8LmN1' },
          roomId: { type: 'string', example: 'SR-4K8M2P' },
          senderId: {
            type: 'string',
            nullable: true,
            example: 'f8a92b10c3d4e5',
          },
          senderUsername: {
            type: 'string',
            nullable: true,
            example: 'santi.martinez',
          },
          senderAvatar: {
            type: 'string',
            nullable: true,
            example: 'SM',
          },
          content: {
            type: 'string',
            example: '¡Hola equipo! Ya compartí los apuntes del taller.',
          },
          createdAt: { type: 'string', format: 'date-time' },
          authorDeleted: {
            type: 'boolean',
            example: false,
            description:
              'Indica si la cuenta del autor original fue eliminada (anonimizado).',
          },
        },
      },
      ForbiddenResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          error: {
            type: 'string',
            example: 'Solo el anfitrión puede editar esta sala.',
          },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          field: { type: 'string', example: 'username' },
          fields: {
            type: 'object',
            additionalProperties: { type: 'string' },
            example: {
              username: 'El nombre de usuario debe tener entre 3 y 20 caracteres.',
              email: 'Escribe un correo válido (ejemplo: ejemplo@correo.com).',
            },
          },
          error: {
            type: 'string',
            example: 'Este nombre de usuario ya está ocupado. Elige otro diferente.',
          },
        },
      },
      UnauthorizedResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          code: {
            type: 'string',
            example: 'auth/requires-recent-login',
            description: 'Código opcional de error de Firebase Authentication.',
          },
          error: {
            type: 'string',
            example:
              'No autorizado. Debes iniciar sesión para acceder a este recurso.',
          },
        },
      },
      ServerErrorResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          error: {
            type: 'string',
            example:
              'Ocurrió un inconveniente en el servidor al procesar tu solicitud. Inténtalo de nuevo en unos segundos.',
          },
        },
      },
      IceServer: {
        type: 'object',
        required: ['urls'],
        properties: {
          urls: {
            oneOf: [
              { type: 'string', example: 'stun:stun.l.google.com:19302' },
              {
                type: 'array',
                items: { type: 'string' },
                example: ['turn:free.expressturn.com:3478'],
              },
            ],
            description: 'URL o arreglo de URLs STUN/TURN configuradas mediante variables de entorno.',
          },
          username: {
            type: 'string',
            description: 'Usuario TURN inyectado desde TURN_USERNAME (solo para servidores TURN).',
          },
          credential: {
            type: 'string',
            description: 'Credencial TURN inyectada desde TURN_CREDENTIAL (solo para servidores TURN).',
          },
        },
      },
      IceServersResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: true },
          hasTurn: {
            type: 'boolean',
            example: true,
            description: 'Indica si hay al menos un servidor TURN configurado para redes con NAT estricto (Wi-Fi / datos móviles).',
          },
          iceServers: {
            type: 'array',
            items: { $ref: '#/components/schemas/IceServer' },
          },
        },
      },
    },
  },
  tags: [
    {
      name: 'Estado del Sistema y Firestore',
      description:
        'Endpoints de verificación de salud y lectura end-to-end desde Cloud Firestore',
    },
    {
      name: 'Identidad y Autenticación',
      description:
        'Gestión de perfiles en Firestore, verificación de Firebase ID Token y validación de unicidad de nombre de usuario en el servidor',
    },
    {
      name: 'Salas de Estudio',
      description:
        'Creación, unión, edición, eliminación con control de anfitrión e historial de chat paginado de salas de estudio (US-06, US-07, US-08 y US-11)',
    },
    {
      name: 'WebRTC e Infraestructura ICE',
      description:
        'Entrega autenticada de servidores STUN/TURN desde variables de entorno para conexiones P2P de audio y video en tiempo real (TS-03, US-09, US-12 y US-13)',
    },
  ],
  paths: {
    '/api/health': {
      get: {
        tags: ['Estado del Sistema y Firestore'],
        summary: 'Verifica que el servicio backend-api está activo',
        responses: {
          '200': {
            description: 'Servicio operativo',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    service: {
                      type: 'string',
                      example: 'studyroom-backend-api',
                    },
                    timestamp: {
                      type: 'string',
                      format: 'date-time',
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/system/status': {
      get: {
        tags: ['Estado del Sistema y Firestore'],
        summary:
          'Lee el documento de estado de conexión desde Cloud Firestore',
        description:
          'Consulta la colección `system_status` en Cloud Firestore. Si el documento aún no existe, lo inicializa automáticamente.',
        responses: {
          '200': {
            description: 'Dato leído exitosamente desde Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    source: {
                      type: 'string',
                      example: 'Cloud Firestore',
                    },
                    data: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', example: 'status' },
                        appName: {
                          type: 'string',
                          example: 'Salón de Estudio Colaborativo en Tiempo Real',
                        },
                        message: {
                          type: 'string',
                          example:
                            'Conexión activa: Este dato proviene en tiempo real de Cloud Firestore a través de la API.',
                        },
                        accessibilityTarget: {
                          type: 'string',
                          example:
                            'WCAG 2.2 Nivel AA (Teclado + Lector de Pantalla)',
                        },
                        activeRoomsCount: { type: 'number', example: 3 },
                        updatedAt: {
                          type: 'string',
                          format: 'date-time',
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '500': {
            description:
              'Error de conexión o credenciales de Firestore no configuradas',
          },
        },
      },
    },
    '/api/users/check-username': {
      get: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Verifica en el servidor si un nombre de usuario tiene formato válido y está disponible en Firestore',
        parameters: [
          {
            name: 'username',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'santi.martinez' },
            description: 'Nombre de usuario a validar (3 a 20 caracteres)',
          },
          {
            name: 'excludeUid',
            in: 'query',
            required: false,
            schema: { type: 'string' },
            description: 'UID opcional del usuario actual',
          },
        ],
        responses: {
          '200': {
            description: 'Resultado de disponibilidad del username',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    available: { type: 'boolean', example: true },
                    username: { type: 'string', example: 'santi.martinez' },
                    message: {
                      type: 'string',
                      example: 'El nombre de usuario está disponible.',
                    },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Formato de nombre de usuario inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/me': {
      get: {
        tags: ['Identidad y Autenticación'],
        summary: 'Obtiene el perfil del usuario autenticado desde Firestore (US-04)',
        description:
          'Requiere Firebase ID Token válido. Devuelve únicamente el perfil asociado al `uid` verificado del token.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Perfil del usuario autenticado',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    requiresUsername: { type: 'boolean', example: false },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado (sin token o token inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'El usuario autenticado aún no tiene perfil registrado en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al consultar Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      put: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Actualiza el perfil completo del usuario autenticado (US-04)',
        description:
          'Valida formatos y longitudes en el servidor, garantiza unicidad atómica de `username` mediante transacción en Firestore y sincroniza cambios de `email` tanto en Firebase Authentication como en Cloud Firestore.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateProfileRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Perfil actualizado correctamente en Firestore y Firebase Auth',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Perfil actualizado correctamente',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Errores de validación en uno o más campos del perfil',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (sin token o token inválido/expirado)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'Perfil no encontrado en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '409': {
            description:
              'Colisión de disponibilidad: el `username` o el `email` ya están en uso por otro estudiante',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al actualizar el perfil',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      patch: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Actualiza parcialmente los datos del perfil del usuario autenticado (US-04)',
        description:
          'Permite enviar únicamente los campos a modificar (`firstName`, `lastName`, `username`, `email`, `avatar`), manteniendo validaciones de formato, unicidad atómica de `username` y sincronización de `email` en Firebase Auth + Firestore.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/PatchProfileRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Perfil actualizado correctamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Perfil actualizado correctamente',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Errores de validación en los campos enviados',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'Perfil no encontrado en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '409': {
            description: 'El `username` o el `email` ya están registrados por otro usuario',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al actualizar el perfil',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      delete: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Elimina definitivamente la cuenta del usuario autenticado y limpia sus datos asociados (US-05)',
        description:
          'Extrae el `uid` únicamente del ID Token verificado. Ejecuta limpieza en cascada mediante `WriteBatch`: libera el `username` en la colección `usernames`, elimina las salas creadas (`rooms` con `hostId == uid`) junto con sus subcolecciones y mensajes, anonimiza mensajes previos del usuario en otras salas sin dejar datos huérfanos, borra `users/{uid}` y elimina definitivamente la cuenta en Firebase Authentication.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Cuenta y datos asociados eliminados definitivamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Cuenta eliminada definitivamente',
                    },
                    summary: {
                      type: 'object',
                      properties: {
                        usernameReleased: {
                          type: 'string',
                          nullable: true,
                          example: 'santi.martinez',
                        },
                        deletedRoomsCount: { type: 'number', example: 2 },
                        anonymizedMessagesCount: { type: 'number', example: 5 },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': {
            description:
              'No autorizado (token faltante, inválido, expirado o requiere reautenticación reciente)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description:
              'Error interno de Firebase Auth o Cloud Firestore al eliminar la cuenta',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/register': {
      post: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Registra el perfil manual en Firestore garantizando unicidad de username por transacción',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['firstName', 'lastName', 'username', 'email'],
                properties: {
                  firstName: { type: 'string', example: 'Santiago' },
                  lastName: { type: 'string', example: 'Martínez' },
                  username: { type: 'string', example: 'santi.martinez' },
                  email: {
                    type: 'string',
                    example: 'ejemplo@correo.com',
                  },
                  avatar: { type: 'string', example: 'SM' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Perfil creado exitosamente en Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Cuenta creada exitosamente.',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Datos inválidos o formato incorrecto',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '409': {
            description:
              'Nombre de usuario o correo ya registrado en el servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/google-sync': {
      post: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Sincroniza el perfil de un usuario autenticado con Google e indica si debe elegir username obligatorio',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  firstName: { type: 'string', example: 'Santiago' },
                  lastName: { type: 'string', example: 'Martínez' },
                  email: {
                    type: 'string',
                    example: 'ejemplo@correo.com',
                  },
                  avatar: { type: 'string', example: 'SM' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Perfil sincronizado con Google',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    requiresUsername: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/username': {
      put: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Asigna o actualiza el nombre de usuario único obligatorio',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['username'],
                properties: {
                  username: { type: 'string', example: 'santi.martinez' },
                  avatar: { type: 'string', example: 'SM' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Username único asignado en Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Nombre de usuario guardado correctamente.',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Formato de nombre de usuario inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '409': {
            description: 'El nombre de usuario ya está ocupado en el servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/profile': {
      put: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Alias de PUT /api/users/me: actualiza nombres, apellidos, avatar, correo y username único del perfil autenticado',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['firstName', 'lastName', 'username'],
                properties: {
                  firstName: { type: 'string', example: 'Santiago' },
                  lastName: { type: 'string', example: 'Martínez' },
                  username: { type: 'string', example: 'santi.martinez' },
                  email: { type: 'string', format: 'email', example: 'ejemplo@correo.com' },
                  avatar: { type: 'string', example: 'SM' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Perfil actualizado correctamente en Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Perfil actualizado correctamente',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Datos inválidos',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '409': {
            description: 'El nombre de usuario o el correo ya están ocupados en el servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al actualizar el perfil',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/auth/register': {
      post: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Registro manual de respaldo mediante Firebase Admin SDK y Firestore',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['firstName', 'lastName', 'username', 'email', 'password'],
                properties: {
                  firstName: { type: 'string', example: 'Santiago' },
                  lastName: { type: 'string', example: 'Martínez' },
                  username: { type: 'string', example: 'santi.martinez' },
                  email: { type: 'string', example: 'ejemplo@correo.com' },
                  password: { type: 'string', example: 'Estudio2026' },
                  avatar: { type: 'string', example: 'SM' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Cuenta creada exitosamente con token de sesión' },
          '400': {
            description: 'Datos de registro inválidos',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '409': {
            description: 'Correo o nombre de usuario ya registrado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/auth/login': {
      post: {
        tags: ['Identidad y Autenticación'],
        summary: 'Inicio de sesión manual de respaldo verificando credenciales en el servidor',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', example: 'ejemplo@correo.com' },
                  password: { type: 'string', example: 'Estudio2026' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Sesión iniciada correctamente' },
          '400': {
            description: 'Datos faltantes o correo con formato inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'Correo o contraseña incorrectos',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms': {
      post: {
        tags: ['Salas de Estudio'],
        summary: 'Crea una nueva sala de estudio para el usuario autenticado (US-06)',
        description:
          'Valida el nombre (3 a 50 caracteres), genera un identificador único legible (`SR-XXXXXX`), guarda la sala en Cloud Firestore asignando al estudiante como `hostId` y retorna HTTP 201.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateRoomDto' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Sala de estudio creada exitosamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Sala creada correctamente.',
                    },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Nombre de sala vacío o fuera de la longitud permitida (3 a 50 caracteres)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (token faltante o inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al crear la sala en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      get: {
        tags: ['Salas de Estudio'],
        summary:
          'Lista las salas propias y las salas a las que se ha unido el usuario autenticado (US-06 y US-08)',
        description:
          'Consulta en Firestore las salas donde `hostId == uid` o donde `participantIds` contiene `uid` (extraído del token verificado), ordenadas de la más reciente a la más antigua.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Listado de salas del estudiante (anfitrión e invitado)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Room' },
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado (token faltante o inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al consultar las salas en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms/joined': {
      get: {
        tags: ['Salas de Estudio'],
        summary:
          'Lista únicamente las salas a las que el usuario se ha unido como invitado (US-08)',
        description:
          'Consulta las salas en Firestore donde `participantIds` contiene `uid` y `hostId != uid`.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Listado de salas unidas como invitado',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Room' },
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al consultar las salas',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms/{id}': {
      get: {
        tags: ['Salas de Estudio'],
        summary: 'Obtiene el detalle de una sala de estudio por su ID (US-06)',
        description:
          'Permite cargar la vista interior `/salas/:id`. Indica además si el estudiante autenticado es el anfitrión (`isHost`).',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'SR-4K8M2P' },
            description: 'Identificador único de la sala de estudio.',
          },
        ],
        responses: {
          '200': {
            description: 'Detalle de la sala encontrada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    isHost: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Identificador de sala inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'No existe una sala con el ID solicitado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al consultar la sala',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      patch: {
        tags: ['Salas de Estudio'],
        summary: 'Edita el nombre de una sala (solo anfitrión — US-07)',
        description:
          'Verifica que `room.hostId === uid` (responde HTTP 403 si no coincide), valida el nuevo nombre (3 a 50 caracteres), actualiza `name` y `updatedAt` en Firestore y notifica a `backend-realtime` para emitir `room:updated` a los sockets conectados en la sala.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'SR-4K8M2P' },
            description: 'Identificador único de la sala de estudio.',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateRoomDto' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Nombre de la sala actualizado correctamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Sala actualizada correctamente.',
                    },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '400': {
            description:
              'Nombre inválido (vacío o fuera del rango de 3 a 50 caracteres)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (token faltante o inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '403': {
            description: 'Permiso denegado: solo el anfitrión puede editar esta sala',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ForbiddenResponse' },
              },
            },
          },
          '404': {
            description: 'La sala solicitada no existe',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al actualizar la sala',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      delete: {
        tags: ['Salas de Estudio'],
        summary: 'Elimina definitivamente una sala y sus mensajes (solo anfitrión — US-07)',
        description:
          'Verifica que `room.hostId === uid` (responde HTTP 403 si no coincide), notifica primero a `backend-realtime` para emitir `room:deleted` a todos los participantes conectados, elimina todos los mensajes de `messages` con `roomId == id` y borra el documento `rooms/{id}` en Firestore.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'SR-4K8M2P' },
            description: 'Identificador único de la sala a eliminar.',
          },
        ],
        responses: {
          '200': {
            description: 'Sala y mensajes asociados eliminados correctamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Sala eliminada correctamente.',
                    },
                    deletedMessagesCount: { type: 'number', example: 12 },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Identificador de sala inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (token faltante o inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '403': {
            description: 'Permiso denegado: solo el anfitrión puede eliminar esta sala',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    error: {
                      type: 'string',
                      example: 'Solo el anfitrión puede eliminar esta sala.',
                    },
                  },
                },
              },
            },
          },
          '404': {
            description: 'La sala solicitada no existe',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al eliminar la sala',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms/{id}/join': {
      post: {
        tags: ['Salas de Estudio'],
        summary: 'Valida y registra la participación de un estudiante en una sala (US-08)',
        description:
          'Verifica que la sala exista (HTTP 404 si no existe), agrega el `uid` autenticado al arreglo `participantIds` en Firestore (`arrayUnion`) si no es el `hostId` y retorna los datos de la sala junto con `isHost`.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'SR-4K8M2P' },
            description: 'Identificador único de la sala a la que desea unirse.',
          },
        ],
        responses: {
          '200': {
            description: 'Unión a la sala verificada y registrada correctamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    isHost: { type: 'boolean', example: false },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Identificador de sala inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (token faltante o inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'La sala indicada no existe o fue eliminada',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al registrar participación en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms/{id}/messages': {
      get: {
        tags: ['Salas de Estudio'],
        summary: 'Consulta el historial paginado de mensajes de una sala (US-11)',
        description:
          'Verifica que la sala exista (HTTP 404 si no existe), consulta la colección `messages` en Firestore filtrando por `roomId == id`, ordena por `createdAt` descendente con límite `limit` (por defecto 50), invierte el lote a orden cronológico ascendente e informa si hay mensajes anteriores mediante `hasMore`.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'SR-4K8M2P' },
            description: 'Identificador único de la sala.',
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: {
              type: 'integer',
              minimum: 1,
              maximum: 100,
              default: 50,
              example: 50,
            },
            description: 'Cantidad máxima de mensajes a retornar por lote (por defecto 50).',
          },
          {
            name: 'before',
            in: 'query',
            required: false,
            schema: {
              type: 'string',
              format: 'date-time',
              example: '2026-12-10T18:30:00.000Z',
            },
            description:
              'Cursor temporal ISO (`createdAt` del mensaje más antiguo ya cargado) para paginar mensajes anteriores.',
          },
        ],
        responses: {
          '200': {
            description: 'Lote de mensajes en orden cronológico ascendente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Message' },
                    },
                    hasMore: { type: 'boolean', example: true },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Parámetros inválidos (`id`, `limit` o `before`)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (token faltante o inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'La sala solicitada no existe',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '500': {
            description: 'Error interno al consultar el historial en Firestore',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/ice-servers': {
      get: {
        tags: ['WebRTC e Infraestructura ICE'],
        summary:
          'Obtiene los servidores STUN/TURN autenticados para negociación WebRTC P2P (TS-03)',
        description:
          'Requiere Firebase ID Token válido. Devuelve la lista `iceServers` (STUN y TURN) leída exclusivamente desde variables de entorno del servidor (`STUN_URL`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`), permitiendo conexiones estables entre dispositivos en distintas redes (Wi-Fi y datos móviles) sin exponer credenciales en el código cliente.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Configuración ICE lista para `new RTCPeerConnection({ iceServers })`',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/IceServersResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado (sin token o token inválido/expirado)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
  },
};
