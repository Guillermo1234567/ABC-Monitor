ALTER TABLE monitoreo_servidor
    ADD COLUMN origen ENUM('Recolector','Demostracion') NULL DEFAULT NULL;

ALTER TABLE monitoreo_bd
    ADD COLUMN origen ENUM('Recolector','Demostracion') NULL DEFAULT NULL;
