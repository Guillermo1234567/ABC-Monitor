export const esQA = process.env.APP_ENV === "qa";
export const rutaApi = esQA ? "/qa-api" : "/api";

export function esBaseQAConfigurada() {
    return esQA && process.env.DB_HOST === "mysql" &&
        process.env.DB_PORT === "3306" && process.env.DB_NAME === "abc_monitor_qa";
}
