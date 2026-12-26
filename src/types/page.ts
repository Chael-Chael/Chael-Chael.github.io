export interface BasePageConfig {
    type: 'about' | 'publication' | 'card' | 'text' | 'blog' | 'experiments' | 'photography';
    title: string;
    description?: string;
}

export interface PublicationPageConfig extends BasePageConfig {
    type: 'publication';
    source: string;
}

export interface TextPageConfig extends BasePageConfig {
    type: 'text';
    source: string;
}

export interface CardItem {
    title: string;
    subtitle?: string;
    date?: string;
    content?: string;
    tags?: string[];
    link?: string;
    image?: string;
    accent?: string;
    npm?: string;
    slug?: string;
    /** YYYY-MM-DD, places the project on the homepage timeline. */
    created?: string;
}

export interface CardPageConfig extends BasePageConfig {
    type: 'card';
    items: CardItem[];
}
