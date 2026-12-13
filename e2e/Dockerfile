# PHP with the extensions the panel needs, and Composer, to run the panel in e2e/run.sh.
FROM php:8.4-cli-alpine3.24
RUN apk add --no-cache git unzip zip icu-libs libzip libpng libjpeg-turbo libwebp freetype mysql-client \
    && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS icu-dev libzip-dev libpng-dev libjpeg-turbo-dev libwebp-dev freetype-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" bcmath gd intl pcntl pdo_mysql zip \
    && apk del .build-deps
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
ENV COMPOSER_HOME=/tmp/composer COMPOSER_CACHE_DIR=/tmp/composer-cache
WORKDIR /app
