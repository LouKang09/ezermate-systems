FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs pos.mjs retail.mjs merchandise.mjs insights.mjs pos-schema.sql ./
RUN npm install --omit=dev --ignore-scripts
COPY public ./public
RUN mkdir -p public/vendor && cp node_modules/lucide/dist/umd/lucide.min.js public/vendor/lucide.js
RUN node --check merchandise.mjs && node --check insights.mjs && node --check public/catalog.js && node --check public/insights.js && node --check retail.mjs && node --check public/storefront.js && node --check public/pos-appearance.js && node --check public/pos-ui.js && node --check pos.mjs && node --check public/retail.js && node --check public/pos-hardware.js && node --check public/pos-app.js && node --check server.mjs && node --check public/app.js && node --check public/experience.js && node --check public/motion.js && node --check public/favicon-enhance.js && node --check public/pricing.js
ENV NODE_ENV=production
ENV PORT=3000
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
