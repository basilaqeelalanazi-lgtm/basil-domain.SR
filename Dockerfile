FROM node:24-slim
WORKDIR /app
COPY . .
ENV HOST=0.0.0.0 \
    PORT=3000 \
    NODE_ENV=production
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "server/index.js"]
