-- CreateEnum
CREATE TYPE "DataSourceType" AS ENUM ('SQLSERVER');

-- CreateTable
CREATE TABLE "DataSource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "DataSourceType" NOT NULL DEFAULT 'SQLSERVER',
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 1433,
    "database" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordEncrypted" TEXT NOT NULL,
    "encrypt" BOOLEAN NOT NULL DEFAULT true,
    "trustServerCertificate" BOOLEAN NOT NULL DEFAULT false,
    "tableSchema" TEXT NOT NULL DEFAULT 'dbo',
    "tableName" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "fieldMapping" JSONB NOT NULL,
    "emptyValues" JSONB NOT NULL,
    "levelValueMap" JSONB NOT NULL,
    "platformValueMap" JSONB NOT NULL,
    "statusId" INTEGER NOT NULL,
    "lastCheckAt" TIMESTAMP(3),
    "lastCheckOk" BOOLEAN,
    "lastCheckError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataSource_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "DataSource" ADD CONSTRAINT "DataSource_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "Status"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
