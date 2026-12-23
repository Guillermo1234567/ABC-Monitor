FROM node:24-alpine AS preparacion
WORKDIR /app
COPY frontend ./frontend
COPY qa/preparar-frontend.cjs ./
RUN node preparar-frontend.cjs

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY qa/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=preparacion /app/frontend/ /usr/share/nginx/html/
