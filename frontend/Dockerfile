# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Tarayıcı paketine gömülür: secret yazmayın. "/api" aynı origin'dir.
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.28-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
# API ayrı adresteyse CSP onu engellemesin.
ARG VITE_API_URL=/api
RUN case "$VITE_API_URL" in http://*|https://*) \
      origin=$(echo "$VITE_API_URL" | sed -E 's#^(https?://[^/?]+).*#\1#') && \
      sed -i "s#connect-src 'self'#connect-src 'self' $origin#" /etc/nginx/conf.d/default.conf ;; \
    esac
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
