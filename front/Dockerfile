FROM node:24-alpine AS base
WORKDIR /app

# ---- dev : ng serve sur 4200, /api relaye vers l'API (proxy.docker.conf.json : l'API s'appelle api dans Docker) ----
FROM base AS dev
EXPOSE 4200
COPY package*.json ./
RUN npm ci
COPY . .
CMD ["npx", "ng", "serve", "--host", "0.0.0.0", "--port", "4200", "--poll", "2000", "--proxy-config", "proxy.docker.conf.json"]

# ---- build : ng build ----
FROM base AS build
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- prod : nginx 1.27 sert les fichiers et relaie /api ----
FROM nginx:1.27-alpine AS prod
COPY nginx.conf /etc/nginx/conf.d/default.conf
# projet "front" dans angular.json : le build sort dans dist/front/browser
COPY --from=build /app/dist/front/browser /usr/share/nginx/html
EXPOSE 8443
