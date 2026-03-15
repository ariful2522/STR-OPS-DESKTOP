FROM node:20-alpine

WORKDIR /app

COPY index.mjs ./index.mjs

ENV NODE_ENV=production
ENV PORT=8787

EXPOSE 8787

CMD ["node", "index.mjs"]