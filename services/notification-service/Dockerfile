FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
# No dependencies, so there is no npm install step
COPY . .
USER node
EXPOSE 3002
CMD ["node", "server.js"]
