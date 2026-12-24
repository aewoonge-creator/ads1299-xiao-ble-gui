#pragma once
#include <stddef.h>
#include <stdint.h>
int wired_init(void (*command)(const char *));
void wired_poll(void);
int wired_send(const char *line);
uint32_t wired_drops(void);
