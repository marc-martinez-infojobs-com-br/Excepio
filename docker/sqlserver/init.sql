-- ==========================================
-- Base de pruebas para fuentes de datos externas (SQL Server)
-- Imita EMP_BRA_AUX.dbo.Exception_Manager y EMP_BRA_AUX.dbo.Logs
-- (ver docs/plans/data-sources/spec.md §4).
--
-- Datos 100 % sintéticos y deterministas (sin RAND), relativos a la
-- fecha actual: todas las filas caen en los últimos 14 días.
-- Solo T-SQL compatible con COMPATIBILITY_LEVEL = 100
-- (sin IIF, CHOOSE, CONCAT ni FORMAT).
--
-- Se ejecuta desde el servicio sqlserver-init de docker-compose.yml.
-- Es idempotente: borra y recrea EXCEPIO en cada ejecución.
-- ==========================================
SET NOCOUNT ON;
GO

USE master;
GO

IF DB_ID(N'EXCEPIO') IS NOT NULL
BEGIN
    ALTER DATABASE EXCEPIO SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    DROP DATABASE EXCEPIO;
END
GO

CREATE DATABASE EXCEPIO COLLATE SQL_Latin1_General_CP1_CI_AS;
GO

ALTER DATABASE EXCEPIO SET COMPATIBILITY_LEVEL = 100;
GO

USE EXCEPIO;
GO

-- ------------------------------------------
-- dbo.Exception_Manager
-- Todas las columnas NOT NULL; '' y '0' representan "vacío".
-- Sin índice por fecha.
-- ------------------------------------------
CREATE TABLE dbo.Exception_Manager (
    Pk_id            int IDENTITY(1,1) NOT NULL,
    MessageException varchar(500)      NOT NULL,
    PublicationDate  smalldatetime     NOT NULL,
    Fk_TypeId        tinyint           NOT NULL,
    Fk_PortalId      int               NOT NULL,
    GlobalException  varchar(4000)     NOT NULL,
    USERNAME         nvarchar(200)     NOT NULL,
    Url              varchar(255)      NOT NULL,
    UserAgent        varchar(4000)     NOT NULL,
    InnerException   varchar(4000)     NOT NULL,
    ClassName        varchar(255)      NOT NULL,
    MethodName       varchar(255)      NOT NULL,
    ServerHost       varchar(100)      NOT NULL,
    ServerIp         varchar(50)       NOT NULL,
    UrlRefer         varchar(255)      NOT NULL,
    ObjectState      varchar(4000)     NOT NULL,
    Application      varchar(100)      NOT NULL,
    CONSTRAINT PK_Exception_Manager PRIMARY KEY CLUSTERED (Pk_id)
);
GO

-- ------------------------------------------
-- dbo.Logs (estilo Serilog)
-- Columnas NULL. Índice en TimeStamp.
-- ------------------------------------------
CREATE TABLE dbo.Logs (
    Id                 int IDENTITY(1,1) NOT NULL,
    Message            nvarchar(max)     NULL,
    MessageTemplate    nvarchar(max)     NULL,
    Level              nvarchar(max)     NULL,
    TimeStamp          datetime          NULL,
    Exception          nvarchar(max)     NULL,
    Properties         nvarchar(max)     NULL,
    UserId             nvarchar(128)     NULL,
    ApplicationContext varchar(250)      NULL,
    RequestPath        varchar(500)      NULL,
    UserAgent          varchar(4000)     NULL,
    RequestParams      nvarchar(max)     NULL,
    Headers            nvarchar(max)     NULL,
    RemoteIp           varchar(50)       NULL,
    MachineIp          varchar(50)       NULL,
    MachineName        nvarchar(100)     NULL,
    SourceContext      nvarchar(500)     NULL,
    ExceptionDetail    nvarchar(max)     NULL,
    CONSTRAINT PK_Logs PRIMARY KEY CLUSTERED (Id)
);
GO

CREATE NONCLUSTERED INDEX IX_Logs_TimeStamp ON dbo.Logs (TimeStamp);
GO

-- ------------------------------------------
-- Datos: dbo.Exception_Manager (100 filas)
-- Fk_TypeId: 3, 5. Fk_PortalId: 3, 4, 40 y 29 (solo 2 filas).
-- ------------------------------------------
DECLARE @now smalldatetime = GETDATE();

WITH n AS (
    SELECT TOP (100) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS i
    FROM sys.all_objects
)
INSERT INTO dbo.Exception_Manager (
    MessageException, PublicationDate, Fk_TypeId, Fk_PortalId, GlobalException,
    USERNAME, Url, UserAgent, InnerException, ClassName, MethodName,
    ServerHost, ServerIp, UrlRefer, ObjectState, Application
)
SELECT
    CASE x.m
        WHEN 0 THEN 'Object reference not set to an instance of an object.'
        WHEN 1 THEN 'Descuento del 100% aplicado dos veces al pedido'
        WHEN 2 THEN 'Columna user_id no encontrada en la consulta'
        WHEN 3 THEN 'Índice [5] fuera de los límites de la matriz'
        WHEN 4 THEN 'Patrón LIKE ''%_[a-z]%'' no válido'
        WHEN 5 THEN 'Timeout expired. The timeout period elapsed prior to completion of the operation.'
        WHEN 6 THEN 'No se pudo enviar el correo de confirmación'
        ELSE        'Input string was not in a correct format.'
    END,
    -- Ids más altos = filas más recientes, repartidas en ~14 días (20160 min)
    DATEADD(MINUTE, -((101 - n.i) * 199 + (n.i * 37) % 60), @now),
    CASE WHEN n.i % 4 = 0 THEN 3 ELSE 5 END,
    CASE
        WHEN n.i % 50 = 7 THEN 29
        WHEN n.i % 3 = 0  THEN 4
        WHEN n.i % 5 = 0  THEN 40
        ELSE 3
    END,
    CASE WHEN n.i % 6 = 0 THEN ''
         ELSE 'System.Exception: ' + 'Error ' + CAST(x.m AS varchar(10)) + CHAR(13) + CHAR(10)
            + '   at Portal.Web.Controllers.' + x.cls + '.' + x.mth + '() in C:\src\Portal.Web\Controllers\'
            + x.cls + '.cs:line ' + CAST(40 + n.i % 60 AS varchar(10)) + CHAR(13) + CHAR(10)
            + '   at System.Web.Mvc.ControllerActionInvoker.InvokeAction(ControllerContext controllerContext, String actionName)'
    END,
    CASE
        WHEN n.i % 3 = 0 THEN N'0'
        WHEN n.i % 7 = 0 THEN N'josé.garcía'
        ELSE N'usuario' + CAST(n.i % 5 AS nvarchar(10))
    END,
    CASE WHEN n.i % 5 = 0 THEN ''
         ELSE 'https://portal.example.test/' + LOWER(x.cls) + '/' + LOWER(x.mth) + '?id=' + CAST(n.i AS varchar(10))
    END,
    CASE n.i % 4
        WHEN 0 THEN ''
        WHEN 1 THEN 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
        WHEN 2 THEN 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
        ELSE        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'
    END,
    CASE WHEN n.i % 4 = 1 THEN 'System.Data.SqlClient.SqlException: Deadlock en la transacción [proceso 54]' ELSE '' END,
    x.cls,
    x.mth,
    CASE WHEN n.i % 2 = 0 THEN 'WEB01' ELSE 'WEB02' END,
    CASE WHEN n.i % 2 = 0 THEN '10.0.0.11' ELSE '10.0.0.12' END,
    CASE WHEN n.i % 3 = 1 THEN 'https://portal.example.test/inicio' ELSE '' END,
    CASE n.i % 5
        WHEN 0 THEN '0'
        WHEN 1 THEN '{"pedidoId":' + CAST(n.i AS varchar(10)) + ',"estado":"pendiente"}'
        ELSE ''
    END,
    CASE n.i % 3
        WHEN 0 THEN 'Portal.Web'
        WHEN 1 THEN 'Portal.Api'
        ELSE        'Backoffice'
    END
FROM n
CROSS APPLY (
    SELECT
        n.i % 8 AS m,
        CASE n.i % 4
            WHEN 0 THEN 'PedidoController'
            WHEN 1 THEN 'ClienteController'
            WHEN 2 THEN 'PagoController'
            ELSE        'CuentaController'
        END AS cls,
        CASE n.i % 3
            WHEN 0 THEN 'Confirmar'
            WHEN 1 THEN 'Listar'
            ELSE        'Guardar'
        END AS mth
) x
ORDER BY n.i;
GO

-- ------------------------------------------
-- Datos: dbo.Logs (100 filas)
-- Level: Error, Warning, Information, Fatal y algún NULL.
-- ApplicationContext: 8 valores, '' y NULL.
-- UserId siempre NULL.
-- ------------------------------------------
DECLARE @now datetime = GETDATE();

WITH n AS (
    SELECT TOP (100) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS i
    FROM sys.all_objects
)
INSERT INTO dbo.Logs (
    Message, MessageTemplate, Level, TimeStamp, Exception, Properties, UserId,
    ApplicationContext, RequestPath, UserAgent, RequestParams, Headers,
    RemoteIp, MachineIp, MachineName, SourceContext, ExceptionDetail
)
SELECT
    x.msg,
    x.tpl,
    x.lvl,
    -- Ids más altos = filas más recientes, repartidas en ~14 días (1209600 s)
    DATEADD(SECOND, -((101 - n.i) * 11940 + (n.i * 337) % 3600), @now),
    CASE WHEN x.lvl IN (N'Error', N'Fatal')
         THEN N'System.InvalidOperationException: ' + x.msg + NCHAR(13) + NCHAR(10)
            + N'   at Bra.Services.' + x.ctx + N'.Execute() in /app/src/' + x.ctx + N'.cs:line '
            + CAST(10 + n.i % 90 AS nvarchar(10))
         ELSE NULL
    END,
    N'<properties><property key=''RequestId''>req-' + CAST(n.i AS nvarchar(10))
        + N'</property><property key=''SourceContext''>Bra.Services.' + x.ctx + N'</property></properties>',
    NULL,
    CASE n.i % 10
        WHEN 0 THEN 'Bra.Api'
        WHEN 1 THEN 'Bra.Web'
        WHEN 2 THEN 'Bra.Backoffice'
        WHEN 3 THEN 'Bra.Jobs'
        WHEN 4 THEN 'Bra.Pagos'
        WHEN 5 THEN 'Bra.Notificaciones'
        WHEN 6 THEN 'Bra.Integraciones'
        WHEN 7 THEN 'Bra.Reporting'
        WHEN 8 THEN ''
        ELSE        NULL
    END,
    CASE WHEN n.i % 6 = 0 THEN NULL
         ELSE '/api/' + LOWER(x.ctx) + '/' + CAST(n.i AS varchar(10))
    END,
    CASE n.i % 3
        WHEN 0 THEN NULL
        WHEN 1 THEN 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
        ELSE        'okhttp/4.12.0'
    END,
    CASE WHEN n.i % 4 = 0 THEN NULL
         ELSE N'{"page":' + CAST(n.i % 7 AS nvarchar(10)) + N',"page_size":"50%"}'
    END,
    N'{"Accept":"application/json","X-Correlation-Id":"corr-' + CAST(n.i AS nvarchar(10)) + N'"}',
    CASE WHEN n.i % 5 = 0 THEN NULL ELSE '192.168.1.' + CAST(10 + n.i % 40 AS varchar(10)) END,
    CASE WHEN n.i % 2 = 0 THEN '10.1.0.21' ELSE '10.1.0.22' END,
    CASE WHEN n.i % 2 = 0 THEN N'BRA-APP01' ELSE N'BRA-APP02' END,
    N'Bra.Services.' + x.ctx,
    CASE WHEN x.lvl = N'Fatal' THEN N'{"Type":"System.InvalidOperationException","HResult":-2146233079}' ELSE NULL END
FROM n
CROSS APPLY (
    SELECT
        CASE
            WHEN n.i % 20 = 19 THEN NULL
            WHEN n.i % 10 IN (0, 1, 2, 3) THEN N'Error'
            WHEN n.i % 10 IN (4, 5) THEN N'Warning'
            WHEN n.i % 10 IN (6, 7) THEN N'Information'
            WHEN n.i % 10 = 8 THEN N'Fatal'
            ELSE N'Information'
        END AS lvl,
        CASE n.i % 7
            WHEN 0 THEN N'Timeout al llamar a /api/pagos tras 30000 ms'
            WHEN 1 THEN N'Usuario sin permisos sobre [dbo].[Pedidos]'
            WHEN 2 THEN N'Uso de CPU al 95% en el nodo'
            WHEN 3 THEN N'Parámetro page_size inválido'
            WHEN 4 THEN N'Petición completada'
            WHEN 5 THEN N'Reintento de conexión con la cola de mensajes'
            ELSE        N'Valor ''[%_]'' no permitido en el filtro'
        END AS msg,
        CASE n.i % 7
            WHEN 0 THEN N'Timeout al llamar a {Path} tras {Elapsed} ms'
            WHEN 1 THEN N'Usuario sin permisos sobre {Resource}'
            WHEN 2 THEN N'Uso de CPU al {Cpu}% en el nodo'
            WHEN 3 THEN N'Parámetro {Name} inválido'
            WHEN 4 THEN N'Petición completada'
            WHEN 5 THEN N'Reintento de conexión con la cola de mensajes'
            ELSE        N'Valor {Value} no permitido en el filtro'
        END AS tpl,
        CASE n.i % 4
            WHEN 0 THEN N'PedidoService'
            WHEN 1 THEN N'PagoService'
            WHEN 2 THEN N'ClienteService'
            ELSE        N'NotificacionService'
        END AS ctx
) x
ORDER BY n.i;
GO

-- ------------------------------------------
-- Resumen
-- ------------------------------------------
SELECT
    DB_NAME() AS database_name,
    (SELECT compatibility_level FROM sys.databases WHERE name = DB_NAME()) AS compatibility_level,
    (SELECT COUNT(*) FROM dbo.Exception_Manager) AS exception_manager_rows,
    (SELECT COUNT(*) FROM dbo.Logs) AS logs_rows;
GO
