# Imagem de produção do bot de WhatsApp do MIP DOCUMENTOS
#
#   docker build -t mip-whatsapp ./automation/whatsapp
#   docker run -d --name mip-whatsapp --restart unless-stopped \
#     --env-file ./automation/whatsapp/.env \
#     -v mip-sessao:/app/sessao -v mip-dados:/app/dados \
#     -p 3001:3001 mip-whatsapp
#
# Os volumes guardam a sessão do WhatsApp (sessao) e as flags (dados):
# sem eles é preciso ler o QR code em cada arranque.

FROM node:22-bookworm-slim

WORKDIR /app

# Dependências primeiro (cache de camadas).
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src
COPY publico ./publico
COPY scripts ./scripts

# Pastas persistentes (montar como volumes em produção).
RUN mkdir -p /app/sessao /app/dados && chown -R node:node /app

USER node
ENV NODE_ENV=production \
    WHATSAPP_SESSAO_DIR=/app/sessao \
    WHATSAPP_DIR_DADOS=/app/dados \
    WHATSAPP_SERVIDOR=true \
    WHATSAPP_PORTA=3001

EXPOSE 3001

# Estado do processo e da ligação ao WhatsApp (HTTP, sem segredos).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WHATSAPP_PORTA||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.js"]
