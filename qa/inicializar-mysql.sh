#!/bin/sh
set -eu
[ "${MYSQL_DATABASE}" = abc_monitor_qa ]
export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"
importar() {
    mysql --protocol=socket --user=root --default-character-set=utf8mb4 --database=abc_monitor_qa
}
{
    printf '%s\n' 'ALTER DATABASE abc_monitor_qa CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
    awk 'NR > 2 { print; if ($0 ~ /^COMMIT;[[:space:]]*$/) exit }' /schema/abc_monitor.sql
    printf '\n'
    cat /schema/001_procedencia_monitoreo.sql
    printf '%s\n' "UPDATE monitoreo_servidor SET origen = 'Demostracion';" "UPDATE monitoreo_bd SET origen = 'Demostracion';"
} | importar
unset MYSQL_PWD
