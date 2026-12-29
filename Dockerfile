FROM node:24-alpine
WORKDIR /appli
COPY package.json package-lock.json LICENSE.md ./
RUN npm ci --omit=dev
COPY src src
COPY data data
COPY public public
COPY marque marque
COPY scripts scripts
RUN mkdir /donnees && chown node /donnees
USER node
ENV HOST=0.0.0.0 PORT=3000 BASE=/donnees/uberwaste.db PRODUCTION=1
VOLUME /donnees
EXPOSE 3000
CMD ["node", "src/serveur.js"]
