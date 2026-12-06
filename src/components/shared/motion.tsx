'use client';

import { Children } from 'react';
import { motion, type Variants } from 'motion/react';

const EASE = [0.22, 1, 0.36, 1] as const;

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
};

/** Fades and lifts a page in when it mounts (used by route templates, so it replays on navigation). */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Reveals each direct child in turn. Children may be server components. */
export function Stagger({
  children,
  className,
  itemClassName = 'min-w-0',
  as = 'div',
  'aria-label': ariaLabel,
}: {
  children: React.ReactNode;
  className?: string;
  itemClassName?: string;
  as?: 'div' | 'section' | 'ul';
  'aria-label'?: string;
}) {
  const Container = motion[as];
  const Item = as === 'ul' ? motion.li : motion.div;
  return (
    <Container
      className={className}
      aria-label={ariaLabel}
      variants={container}
      initial="hidden"
      animate="show"
    >
      {Children.map(children, (child) =>
        child === null || child === false ? null : (
          <Item variants={item} className={itemClassName}>
            {child}
          </Item>
        ),
      )}
    </Container>
  );
}
