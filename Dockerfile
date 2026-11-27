# ---- build the web app ----
FROM node:22-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

# ---- runtime ----
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY package.json ./
RUN npm install --omit=dev
COPY server ./server
COPY --from=build /app/web/dist ./web/dist
EXPOSE 8080
CMD ["node", "server/index.js"]
